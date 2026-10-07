const { Events } = require('discord.js');
const { GUILD_ID } = require('../config');
const { checkAndAnnounceNouveaute } = require('../services/changelog');
const { createLogger } = require('../logger');

const log = createLogger('bot');

module.exports = {
  name: Events.ClientReady,
  once: true,

  async execute(client) {
    log.info(`Connecté en tant que ${client.user.tag}`);
    log.info(`Prêt ! Guild cible : ${GUILD_ID}`);

    try {
      await checkAndAnnounceNouveaute(client);
    } catch (err) {
      log.error("Échec de l'annonce des nouveautés :", err);
    }
  },
};
