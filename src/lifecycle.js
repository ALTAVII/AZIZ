// ============================================================
// lifecycle.js — Arrêt propre et filets de sécurité du processus
//
//  - SIGINT / SIGTERM : on ferme le serveur HTTP et la connexion Discord avant de quitter
//  - unhandledRejection : loguée, le bot continue (une promesse oubliée ne doit pas le tuer)
//  - uncaughtException : l'état est incertain → on logue puis on s'arrête proprement
//    avec un code d'erreur (le gestionnaire de processus se charge du redémarrage)
// ============================================================

const playing = require('./services/playing');
const music = require('./services/music');
const voiceChat = require('./services/voiceChat');
const { closeDatabase } = require('./services/database');
const { stopServer } = require('./keepAlive');
const { createLogger } = require('./logger');

const log = createLogger('process');

const FORCE_EXIT_AFTER_MS = 10_000;

/**
 * @param {{ client: import('discord.js').Client, server?: import('http').Server | null }} resources
 *   Objet mutable : `server` peut être renseigné après l'appel, une fois le serveur démarré.
 */
function installProcessHandlers(resources) {
  let shuttingDown = false;

  async function shutdown(reason, exitCode = 0) {
    if (shuttingDown) return;
    shuttingDown = true;
    log.info(`Arrêt en cours (${reason})...`);

    // Garde-fou : si la fermeture bloque, on force la sortie
    setTimeout(() => {
      log.error('Fermeture trop longue, arrêt forcé');
      process.exit(exitCode || 1);
    }, FORCE_EXIT_AFTER_MS).unref();

    playing.clear();
    voiceChat.stopAll();
    // Avant de fermer Discord : le casque serveur ne s'enlève que tant que le bot est connecté
    await music.stopAll().catch((err) => log.error("Erreur pendant l'arrêt de la musique :", err));

    const results = await Promise.allSettled([stopServer(resources.server), resources.client.destroy()]);
    for (const result of results) {
      if (result.status === 'rejected') log.error('Erreur pendant la fermeture :', result.reason);
    }

    try {
      await closeDatabase();
    } catch (err) {
      log.error('Erreur pendant la fermeture de la base :', err);
    }

    log.info('Arrêt terminé');
    process.exit(exitCode);
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  process.on('unhandledRejection', (reason) => {
    log.error('Promesse rejetée non gérée :', reason);
  });

  process.on('uncaughtException', (err) => {
    log.error('Exception non interceptée :', err);
    shutdown('uncaughtException', 1);
  });

  return { shutdown };
}

module.exports = { installProcessHandlers };
