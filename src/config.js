// ============================================================
// config.js — Configuration centralisée (variables d'environnement, chemins)
// ============================================================

const path = require('path');

const ROOT = path.join(__dirname, '..');

// Charge .env depuis la racine du projet, quel que soit le dossier d'où le script est lancé
require('dotenv').config({ path: path.join(ROOT, '.env') });

module.exports = {
  ROOT,

  DISCORD_TOKEN: process.env.DISCORD_TOKEN,
  CLIENT_ID: process.env.CLIENT_ID || process.env.DISCORD_CLIENT_ID,
  GUILD_ID: process.env.GUILD_ID,
  PORT: process.env.PORT || 3000,

  // Discussion vocale (« @Aziz viens ») : clé à créer sur https://aistudio.google.com/apikey
  GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  GEMINI_LIVE_MODEL: process.env.GEMINI_LIVE_MODEL || 'gemini-live-1',
  GEMINI_VOICE: process.env.GEMINI_VOICE || 'Puck',
  // Transcrit ce qui est dit pendant que le bot parle, pour savoir si on l'appelle
  GEMINI_EARS_MODEL: process.env.GEMINI_EARS_MODEL || 'gemini-transcribe-live-1',
  // Recherche Google pendant la discussion vocale (VOICE_SEARCH=off pour la couper)
  VOICE_SEARCH: process.env.VOICE_SEARCH !== 'off',
  // Commandes du bot données à la voix, avec les droits de la personne (VOICE_COMMANDS=off pour les couper)
  VOICE_COMMANDS: process.env.VOICE_COMMANDS !== 'off',
  // Rapports écrits, seulement pour « @Aziz viens --rapport » (VOICE_REPORTS=off pour les interdire)
  VOICE_REPORTS: process.env.VOICE_REPORTS !== 'off',
  // Membres que le bot considère comme ses vrais frères en vocal
  BROTHER_IDS: ['1096425934011244554', '741417135879749802'],
  // « Patron » du bot dans la discussion vocale : il l'adore et ne le clashe jamais
  BOSS_ID: '294158987144986624',
  // Membres que le bot ne sort jamais du vocal sur un ordre à la voix, même donné par un admin
  NEVER_DISCONNECT_IDS: ['294158987144986624'],

  // Rôle donnant accès aux commandes d'administration
  ADMIN_ROLE_ID: process.env.ADMIN_ROLE_ID || '1523716970376200223',

  // Salon des annonces de nouveautés ; sans lui, celui enregistré dans la base (scripts/setup-log-channel.js)
  LOG_CHANNEL_ID: process.env.LOG_CHANNEL_ID?.trim(),

  // Base MySQL / MariaDB des configurations de serveurs
  DATABASE: {
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT) || 3306,
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    sslMode: process.env.DB_SSL,
  },
  // Anciens fichiers de configuration, importés une fois dans la base (voir services/database.js)
  LEGACY_JSON_FILES: {
    roleReactions: path.join(ROOT, 'roleReactions.json'),
    airport: path.join(ROOT, 'airportConfig.json'),
    log: path.join(ROOT, 'logConfig.json'),
  },

  CHANGELOG_FILE: path.join(ROOT, 'CHANGELOG.md'),
  ASSETS_DIR: path.join(ROOT, 'assets'),
};
