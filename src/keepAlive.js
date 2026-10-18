// ============================================================
// keepAlive.js — Mini serveur HTTP de keep-alive
//  - GET / : répond « Bot actif » (UptimeRobot ou autre ping externe pour garder le bot actif)
// ============================================================

const http = require('http');
const { PORT } = require('./config');
const { createLogger } = require('./logger');

const log = createLogger('Serveur HTTP');

/**
 * Démarre le serveur. La promesse est rejetée si le port est inutilisable (ex: EADDRINUSE).
 * @returns {Promise<import('http').Server>}
 */
function startServer() {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bot actif ✅');
  });

  return new Promise((resolve, reject) => {
    server.listen(PORT);
    server.once('listening', () => {
      log.info(`Démarré sur le port ${PORT}`);
      resolve(server);
    });
    server.once('error', reject);
    // Après le démarrage, une erreur du serveur est loguée sans faire planter le bot
    server.on('error', (err) => log.error('Erreur serveur :', err));
  });
}

/**
 * Arrête proprement le serveur : plus de nouvelles connexions, fermeture des connexions inactives.
 * @param {import('http').Server | null} server
 * @returns {Promise<void>}
 */
function stopServer(server) {
  if (!server) return Promise.resolve();
  return new Promise((resolve) => {
    server.close(() => resolve());
    server.closeIdleConnections?.();
  });
}

module.exports = { startServer, stopServer };
