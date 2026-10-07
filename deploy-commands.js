// ============================================================
// deploy-commands.js — Enregistrement manuel des commandes slash
//   npm run deploy-commands
// (le bot le fait déjà automatiquement à chaque démarrage)
// ============================================================

const { deployCommands } = require('./src/services/deployCommands');
const { createLogger } = require('./src/logger');

deployCommands().catch((err) => {
  createLogger('deploy').error("Erreur lors de l'enregistrement des commandes :", err);
  process.exit(1);
});
