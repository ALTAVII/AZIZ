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
  CLIENT_SECRET: process.env.DISCORD_CLIENT_SECRET,
  GUILD_ID: process.env.GUILD_ID,
  DASHBOARD_CALLBACK_URL: process.env.DASHBOARD_CALLBACK_URL,
  PORT: process.env.PORT || 3000,

  // Rôle donnant accès aux commandes d'administration et au dashboard
  ADMIN_ROLE_ID: process.env.ADMIN_ROLE_ID || '1523716970376200223',

  // Fichiers de données (à la racine du projet)
  ROLE_REACTIONS_FILE: path.join(ROOT, 'roleReactions.json'),
  LOG_CONFIG_FILE: path.join(ROOT, 'logConfig.json'),
  CHANGELOG_FILE: path.join(ROOT, 'CHANGELOG.md'),
};
