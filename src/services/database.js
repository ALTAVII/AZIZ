// ============================================================
// database.js — Configurations enregistrées dans une base MySQL / MariaDB en ligne
//
//   aziz_guild_config  une ligne par serveur et par système ('rolereact' | 'airport')
//   aziz_settings      réglages du bot entier (salon de logs, imports déjà faits)
//
// Les anciens fichiers JSON sont importés une seule fois, dès qu'ils sont trouvés. Ils ne sont
// ni modifiés ni supprimés, et n'écrasent jamais ce qui est déjà dans la base.
// ============================================================

const fs = require('fs');
const path = require('path');
const { setTimeout } = require('timers/promises');
const mysql = require('mysql2/promise');
const { DATABASE, GUILD_ID, LEGACY_JSON_FILES } = require('../config');
const { createLogger } = require('../logger');

const log = createLogger('database');

// LONGTEXT et pas JSON : MySQL changerait l'ordre des clés, donc celui des jeux du panneau de rôles
const TABLES = [
  `CREATE TABLE IF NOT EXISTS aziz_guild_config (
    kind     VARCHAR(32) NOT NULL,
    guild_id VARCHAR(32) NOT NULL,
    data     LONGTEXT NOT NULL,
    PRIMARY KEY (kind, guild_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`,
  `CREATE TABLE IF NOT EXISTS aziz_settings (
    name  VARCHAR(64) NOT NULL PRIMARY KEY,
    value LONGTEXT NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`,
];

// Connexion coupée par le serveur ou le réseau, ou deux écritures qui se bloquent : on réessaie
const RETRY_CODES = new Set(['PROTOCOL_CONNECTION_LOST', 'ECONNRESET', 'EPIPE', 'ER_LOCK_DEADLOCK']);
const MAX_ATTEMPTS = 4;

// Chiffrement de la connexion (DB_SSL)
const SSL_MODES = {
  on: {},
  'self-signed': { rejectUnauthorized: false },
};

const CONNECTION_ERRORS = {
  ER_ACCESS_DENIED_ERROR: 'utilisateur ou mot de passe refusé (DB_USER, DB_PASSWORD)',
  ER_DBACCESS_DENIED_ERROR: "cet utilisateur n'a pas accès à la base (DB_NAME)",
  ER_BAD_DB_ERROR: "cette base n'existe pas (DB_NAME)",
  ER_HOST_NOT_PRIVILEGED: "la base refuse les connexions depuis cette adresse (« Connections from » dans l'hébergeur)",
  ECONNREFUSED: 'connexion refusée (DB_HOST, DB_PORT)',
  ENOTFOUND: 'adresse introuvable (DB_HOST)',
  ETIMEDOUT: 'aucune réponse (DB_HOST, DB_PORT)',
};

/** Raison d'un échec de connexion, en clair et sans le mot de passe. */
function explainConnectionError(err) {
  if (/RSA public key/.test(err.message))
    return 'la base exige une connexion chiffrée (ajoute DB_SSL=self-signed dans .env)';
  if (/self.signed certificate/i.test(err.message))
    return 'certificat non reconnu (DB_SSL=self-signed pour l’accepter)';
  return CONNECTION_ERRORS[err.code] ?? err.message;
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Lectures et écritures, sur la réserve de connexions ou à l'intérieur d'une transaction. */
class Queries {
  /** @param {(sql: string, values: string[]) => Promise<any>} execute */
  constructor(execute) {
    this.execute = execute;
  }

  /** @returns {Promise<object | null>} */
  async getGuild(kind, guildId) {
    const rows = await this.execute('SELECT data FROM aziz_guild_config WHERE kind = ? AND guild_id = ?', [
      kind,
      guildId,
    ]);
    return rows.length ? JSON.parse(rows[0].data) : null;
  }

  async setGuild(kind, guildId, data) {
    const json = JSON.stringify(data);
    await this.execute(
      'INSERT INTO aziz_guild_config (kind, guild_id, data) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE data = ?',
      [kind, guildId, json, json],
    );
  }

  /** @returns {Promise<any>} null si le réglage n'existe pas */
  async getSetting(name) {
    const rows = await this.execute('SELECT value FROM aziz_settings WHERE name = ?', [name]);
    return rows.length ? JSON.parse(rows[0].value) : null;
  }

  async setSetting(name, value) {
    const json = JSON.stringify(value);
    await this.execute('INSERT INTO aziz_settings (name, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = ?', [
      name,
      json,
      json,
    ]);
  }
}

class Database extends Queries {
  /** @param {import('mysql2/promise').Pool} pool */
  constructor(pool) {
    super((sql, values) => this.#retry(async () => (await pool.execute(sql, values))[0]));
    this.pool = pool;
  }

  /**
   * Ouvre la base et crée les tables si besoin.
   * @param {{ host: string, port: number, user: string, password: string, database: string, sslMode?: string }} options
   */
  static async open({ sslMode, ...options }) {
    if (sslMode && !SSL_MODES[sslMode]) throw new Error('DB_SSL doit valoir « on » ou « self-signed »');
    const pool = mysql.createPool({
      ...options,
      ...(sslMode && { ssl: SSL_MODES[sslMode] }),
      charset: 'utf8mb4',
      connectionLimit: 5,
      connectTimeout: 10_000,
      enableKeepAlive: true,
    });
    const database = new Database(pool);
    try {
      for (const sql of TABLES) await database.execute(sql, []);
      return database;
    } catch (err) {
      await pool.end().catch(() => {});
      throw new Error(`Base de données inaccessible : ${explainConnectionError(err)}`, { cause: err });
    }
  }

  async #retry(run) {
    for (let attempt = 1; ; attempt++) {
      try {
        return await run();
      } catch (err) {
        if (!RETRY_CODES.has(err.code) || attempt === MAX_ATTEMPTS) throw err;
        log.debug(`Nouvel essai après ${err.code}`);
        // Délai variable, pour que deux écritures bloquées ne se recroisent pas
        await setTimeout(attempt * 50 * (1 + Math.random()));
      }
    }
  }

  /**
   * Tout est enregistré, ou rien si `run` échoue. `run` peut être relancé.
   * @template T
   * @param {(queries: Queries) => Promise<T>} run
   * @returns {Promise<T>}
   */
  transaction(run) {
    return this.#retry(async () => {
      const connection = await this.pool.getConnection();
      try {
        await connection.beginTransaction();
        const result = await run(new Queries(async (sql, values) => (await connection.execute(sql, values))[0]));
        await connection.commit();
        connection.release();
        return result;
      } catch (err) {
        // Fermer la connexion annule la transaction, même si le serveur ne répond plus
        connection.destroy();
        throw err;
      }
    });
  }

  /**
   * Lit, modifie puis enregistre la configuration d'un serveur. La ligne est verrouillée : deux
   * modifications simultanées (ou un script lancé à côté du bot) ne s'effacent pas l'une l'autre.
   * @template T
   * @param {(current: object | null) => T} change Retourne la configuration à enregistrer
   * @returns {Promise<T>}
   */
  updateGuild(kind, guildId, change) {
    return this.transaction(async (queries) => {
      const key = [kind, guildId];
      // Crée la ligne si besoin (« null » = pas encore configuré) et la verrouille dans tous les cas
      await queries.execute(
        "INSERT INTO aziz_guild_config (kind, guild_id, data) VALUES (?, ?, 'null') ON DUPLICATE KEY UPDATE data = data",
        key,
      );
      const [row] = await queries.execute(
        'SELECT data FROM aziz_guild_config WHERE kind = ? AND guild_id = ? FOR UPDATE',
        key,
      );
      const next = change(JSON.parse(row.data));
      await queries.setGuild(kind, guildId, next);
      return next;
    });
  }

  async close() {
    await this.pool.end();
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
async function importGuilds(queries, kind, guilds) {
  let imported = 0;
  let kept = 0;
  for (const [guildId, data] of Object.entries(isObject(guilds) ? guilds : {})) {
    if (!isObject(data)) continue;
    if (await queries.getGuild(kind, guildId)) {
      kept++;
    } else {
      await queries.setGuild(kind, guildId, data);
      imported++;
    }
  }
  return `${imported} serveur(s)${kept ? `, ${kept} déjà dans la base et gardé(s) tel(s) quel(s)` : ''}`;
}

/**
 * Importe les anciens fichiers JSON qui ne l'ont pas encore été.
 * @param {Database} database
 * @param {{ roleReactions: string, airport: string, log: string }} files
 * @param {string} [homeGuildId] Serveur du panneau de l'ancien format, qui n'en connaissait qu'un
 */
async function importLegacyJson(database, files, homeGuildId) {
  const importOnce = async (file, run) => {
    const name = path.basename(file);
    if (await database.getSetting(`import:${name}`)) return;
    const content = readLegacyJson(file);
    if (!content) return;
    const summary = await database.transaction(async (queries) => {
      const result = await run(queries, content);
      await queries.setSetting(`import:${name}`, new Date().toISOString());
      return result;
    });
    log.info(`${name} importé : ${summary}`);
  };

  const { roles: oldPanel } = readLegacyJson(files.roleReactions) ?? {};
  if (oldPanel && !homeGuildId) {
    log.warn('roleReactions.json : ancien panneau détecté mais GUILD_ID est absent, import reporté');
  } else {
    await importOnce(files.roleReactions, (queries, { guilds, channelId, messageId, roles }) => {
      const all = isObject(guilds) ? { ...guilds } : {};
      if (roles && !all[homeGuildId]) all[homeGuildId] = { channelId, messageId, roles, messages: {} };
      return importGuilds(queries, 'rolereact', all);
    });
  }

  await importOnce(files.airport, (queries, { guilds }) => importGuilds(queries, 'airport', guilds));

  await importOnce(files.log, async (queries, content) => {
    if (await queries.getSetting('log')) return 'réglage déjà dans la base, gardé tel quel';
    await queries.setSetting('log', content);
    return 'salon de logs';
  });
}

async function openBotDatabase() {
  const required = { DB_HOST: DATABASE.host, DB_NAME: DATABASE.database, DB_USER: DATABASE.user };
  const missing = Object.keys(required).filter((name) => !required[name]);
  if (missing.length) throw new Error(`Base de données non configurée : ${missing.join(', ')} à remplir dans .env`);

  const database = await Database.open(DATABASE);
  try {
    await importLegacyJson(database, LEGACY_JSON_FILES, GUILD_ID);
  } catch (err) {
    await database.close();
    throw err;
  }
  log.info(`Connecté à la base ${DATABASE.database}`);
  return database;
}

/** @type {Promise<Database> | null} */
let current = null;

/** Base du bot, ouverte (et remplie avec les anciens fichiers) au premier appel. */
function getDatabase() {
  current ??= openBotDatabase().catch((err) => {
    current = null; // on pourra réessayer
    throw err;
  });
  return current;
}

async function closeDatabase() {
  const database = await current;
  current = null;
  await database?.close();
}

module.exports = {
  Database,
  importLegacyJson,
  getDatabase,
  closeDatabase,
  /** Tests : remplace la base du bot. */
  _setDatabase: (database) => {
    current = Promise.resolve(database);
  },
};
