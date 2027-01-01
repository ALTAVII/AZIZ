// ============================================================
// database.js — Configurations enregistrées dans une base SQLite (data/aziz.db)
//
//   guild_config  une ligne par serveur et par système ('rolereact' | 'airport')
//   settings      réglages du bot entier (salon de logs, imports déjà faits)
//
// Les anciens fichiers JSON sont importés une seule fois, dès qu'ils sont trouvés. Ils ne sont
// ni modifiés ni supprimés, et n'écrasent jamais ce qui est déjà dans la base.
// ============================================================

const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { DATABASE_FILE, GUILD_ID, LEGACY_JSON_FILES } = require('../config');
const { createLogger } = require('../logger');

const log = createLogger('database');

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS guild_config (
    kind     TEXT NOT NULL,
    guild_id TEXT NOT NULL,
    data     TEXT NOT NULL,
    PRIMARY KEY (kind, guild_id)
  );
  CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`;

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

class Database {
  /** @param {string} file Chemin de la base, ou ':memory:' */
  constructor(file) {
    if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    try {
      // Un script de maintenance peut écrire pendant que le bot tourne : on attend son tour
      this.db.exec('PRAGMA busy_timeout = 5000');
      this.db.exec(SCHEMA);
    } catch (err) {
      this.db.close();
      throw new Error(`Base ${file} inutilisable : ${err.message}`, { cause: err });
    }
  }

  /** @returns {object | null} */
  getGuild(kind, guildId) {
    const row = this.db.prepare('SELECT data FROM guild_config WHERE kind = ? AND guild_id = ?').get(kind, guildId);
    return row ? JSON.parse(row.data) : null;
  }

  setGuild(kind, guildId, data) {
    this.db
      .prepare(
        'INSERT INTO guild_config (kind, guild_id, data) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET data = excluded.data',
      )
      .run(kind, guildId, JSON.stringify(data));
  }

  /** @returns {any} null si le réglage n'existe pas */
  getSetting(key) {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    return row ? JSON.parse(row.value) : null;
  }

  setSetting(key, value) {
    this.db
      .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT DO UPDATE SET value = excluded.value')
      .run(key, JSON.stringify(value));
  }

  /**
   * Tout est enregistré, ou rien si `run` lève une erreur. `run` doit être synchrone.
   * @template T
   * @param {() => T} run
   * @returns {T}
   */
  transaction(run) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = run();
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  close() {
    this.db.close();
  }
}

/** Contenu d'un ancien fichier JSON, ou null s'il est absent ou illisible. */
function readLegacyJson(file) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf-8');
  } catch (err) {
    if (err.code !== 'ENOENT') log.error(`Lecture de ${path.basename(file)} impossible :`, err);
    return null;
  }
  try {
    const parsed = JSON.parse(raw.replace(/^\uFEFF/, '')); // ignore un éventuel BOM UTF-8
    if (!isObject(parsed)) throw new Error('le contenu doit être un objet JSON');
    return parsed;
  } catch (err) {
    log.error(`${path.basename(file)} illisible, non importé (corrige-le puis redémarre) : ${err.message}`);
    return null;
  }
}

/** Ajoute les serveurs d'un ancien fichier. Ceux déjà dans la base sont gardés tels quels. */
function importGuilds(database, kind, guilds, fileName) {
  let imported = 0;
  for (const [guildId, data] of Object.entries(isObject(guilds) ? guilds : {})) {
    if (!isObject(data)) continue;
    if (database.getGuild(kind, guildId)) {
      log.warn(`${fileName} : serveur ${guildId} déjà dans la base, ancienne configuration ignorée`);
      continue;
    }
    database.setGuild(kind, guildId, data);
    imported++;
  }
  log.info(`${fileName} importé : ${imported} serveur(s)`);
}

/**
 * Importe les anciens fichiers JSON qui ne l'ont pas encore été.
 * @param {Database} database
 * @param {{ roleReactions: string, airport: string, log: string }} files
 * @param {string} [homeGuildId] Serveur du panneau de l'ancien format, qui n'en connaissait qu'un
 */
function importLegacyJson(database, files, homeGuildId) {
  const importOnce = (file, run) => {
    const name = path.basename(file);
    if (database.getSetting(`import:${name}`)) return;
    const content = readLegacyJson(file);
    if (!content) return;
    database.transaction(() => {
      // `false` : il reste quelque chose à importer, on réessaiera au prochain démarrage
      if (run(content, name) !== false) database.setSetting(`import:${name}`, new Date().toISOString());
    });
  };

  importOnce(files.roleReactions, ({ guilds, channelId, messageId, roles }, name) => {
    const all = isObject(guilds) ? { ...guilds } : {};
    if (roles && !homeGuildId) {
      log.warn(`${name} : ancien panneau détecté mais GUILD_ID est absent, import reporté`);
      return false;
    }
    if (roles && !all[homeGuildId]) all[homeGuildId] = { channelId, messageId, roles, messages: {} };
    importGuilds(database, 'rolereact', all, name);
  });

  importOnce(files.airport, ({ guilds }, name) => importGuilds(database, 'airport', guilds, name));

  importOnce(files.log, (content, name) => {
    if (database.getSetting('log')) return log.warn(`${name} : réglage déjà dans la base, ancien fichier ignoré`);
    database.setSetting('log', content);
    log.info(`${name} importé`);
  });
}

let current = null;

/** Base du bot, ouverte (et remplie avec les anciens fichiers) au premier appel. */
function getDatabase() {
  if (!current) {
    const database = new Database(DATABASE_FILE);
    importLegacyJson(database, LEGACY_JSON_FILES, GUILD_ID);
    current = database;
  }
  return current;
}

function closeDatabase() {
  current?.close();
  current = null;
}

module.exports = {
  Database,
  importLegacyJson,
  getDatabase,
  closeDatabase,
  /** Tests : remplace la base du bot. */
  _setDatabase: (database) => {
    current = database;
  },
};
