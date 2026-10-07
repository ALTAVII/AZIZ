// ============================================================
// server/index.js — Serveur Express
//  - GET /  : keep-alive (UptimeRobot ou autre ping externe pour garder le bot actif)
//  - /api/* : API du dashboard
// ============================================================

const express = require('express');
const { PORT } = require('../config');
const { createAuthRouter, verifyDashboardAuth } = require('./auth');
const { createBansRouter } = require('./routes/bans');
const { createRoleReactsRouter } = require('./routes/rolereacts');
const { createGuildRouter } = require('./routes/guild');
const { createLogger } = require('../logger');

const log = createLogger('Serveur HTTP');

/**
 * @param {import('discord.js').Client} client
 * @returns {import('express').Express}
 */
function createApp(client) {
  const app = express();

  app.use(express.json());
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*'); // Permet au dashboard d'appeler cette API
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') {
      return res.sendStatus(200);
    }
    next();
  });

  app.get('/', (req, res) => res.send('Bot actif ✅'));

  // Authentification (OAuth2) : publique, puis le reste de l'API exige un utilisateur autorisé
  app.use('/api/auth', createAuthRouter());
  app.use('/api/bans', verifyDashboardAuth, createBansRouter(client));
  app.use('/api/rolereacts', verifyDashboardAuth, createRoleReactsRouter(client));
  app.use('/api/guild', verifyDashboardAuth, createGuildRouter(client));

  // Dernier filet de sécurité : toute erreur non gérée répond en JSON au lieu de laisser la requête pendre
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || err.statusCode || 500;
    // Erreur du client (JSON invalide…) : un simple avertissement ; erreur serveur : pile complète
    if (status >= 500) log.error(`${req.method} ${req.originalUrl} :`, err);
    else log.warn(`${req.method} ${req.originalUrl} : ${err.message}`);
    if (res.headersSent) return;
    res.status(status).json({ error: status >= 500 ? 'Erreur interne du serveur' : 'Requête invalide' });
  });

  return app;
}

/**
 * Démarre le serveur HTTP. La promesse est rejetée si le port est inutilisable (ex: EADDRINUSE).
 * @param {import('discord.js').Client} client
 * @returns {Promise<import('http').Server>}
 */
function startServer(client) {
  const app = createApp(client);

  return new Promise((resolve, reject) => {
    const server = app.listen(PORT);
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

module.exports = { createApp, startServer, stopServer };
