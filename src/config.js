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

  // Rôle donnant accès aux commandes d'administration
  ADMIN_ROLE_ID: process.env.ADMIN_ROLE_ID || '1523716970376200223',

  // Fichiers de données (à la racine du projet)
  ROLE_REACTIONS_FILE: path.join(ROOT, 'roleReactions.json'),
  LOG_CONFIG_FILE: path.join(ROOT, 'logConfig.json'),
  AIRPORT_CONFIG_FILE: path.join(ROOT, 'airportConfig.json'),
  CHANGELOG_FILE: path.join(ROOT, 'CHANGELOG.md'),
  ASSETS_DIR: path.join(ROOT, 'assets'),
};
