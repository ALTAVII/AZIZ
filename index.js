// ============================================================
// index.js — Bot Discord "Aziz"
// Point d'entrée : assemble les modules de src/ puis connecte le bot.
//
//   src/commands/   une commande par fichier (définition + exécution)
//   src/events/     événements Discord (ready, interactions, réactions)
//   src/services/   logique partagée (rôles-réactions, changelog, déploiement…)
//   src/keepAlive.js  mini serveur HTTP de keep-alive
// ============================================================

const { DISCORD_TOKEN } = require('./src/config');
const { createClient } = require('./src/client');
const { loadCommands } = require('./src/commands');
const { registerEvents } = require('./src/events');
const { startServer } = require('./src/keepAlive');
const { getDatabase } = require('./src/services/database');
const { deployCommands } = require('./src/services/deployCommands');
const { installProcessHandlers } = require('./src/lifecycle');
const { createLogger } = require('./src/logger');

const log = createLogger('bot');

async function main() {
  // Une base inaccessible doit arrêter le démarrage, pas faire croire que rien n'est configuré
  await getDatabase();

  const client = createClient();
  const resources = { client, server: null };
  const { shutdown } = installProcessHandlers(resources);

  // Chargement des commandes en premier : une commande invalide fait échouer le démarrage tout de suite
  client.commands = loadCommands();
  registerEvents(client);

  // Enregistre les commandes slash auprès de Discord à chaque démarrage.
  // Un échec (ex: limite de débit) est loggé mais n'empêche pas le bot de démarrer.
  deployCommands(client.commands).catch((err) => log.error("Échec de l'enregistrement des commandes :", err));

  try {
    resources.server = await startServer();
  } catch (err) {
    log.error('Impossible de démarrer le serveur HTTP :', err);
    return shutdown('serveur HTTP indisponible', 1);
  }

  try {
    await client.login(DISCORD_TOKEN);
  } catch (err) {
    log.error('Échec de connexion :', err);
    return shutdown('échec de connexion Discord', 1);
  }
}

main().catch((err) => {
  log.error('Erreur fatale au démarrage :', err);
  process.exit(1);
});
