// ============================================================
// events/index.js — Branchement des événements Discord sur le client
// ============================================================

const { Events } = require('discord.js');
const ready = require('./ready');
const interactionCreate = require('./interactionCreate');
const messageReaction = require('./messageReaction');
const airport = require('./airport');
const voiceChat = require('./voiceChat');
const music = require('./music');
const status = require('./status');
const { refreshStatus } = require('../services/status');
const { createLogger } = require('../logger');

const log = createLogger('client');

/**
 * @param {import('discord.js').Client} client Doit déjà porter `client.commands`
 */
function registerEvents(client) {
  client.once(ready.name, (...args) => ready.execute(...args));
  client.on(interactionCreate.name, interactionCreate.createHandler(client));

  for (const event of [...messageReaction, ...airport, ...voiceChat, ...music, ...status]) {
    client.on(event.name, (...args) => event.execute(...args));
  }

  // Après une reconnexion complète, Discord a oublié le statut : on le renvoie
  client.on(Events.ShardReady, () => {
    if (client.isReady()) refreshStatus(client);
  });

  // Un événement d'erreur sans écouteur ferait planter le processus
  client.on('error', (err) => log.error('Erreur client :', err));
  client.on('warn', (message) => log.warn(message));
}

module.exports = { registerEvents };
