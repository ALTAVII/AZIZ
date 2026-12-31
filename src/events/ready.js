const { Events } = require('discord.js');
const { checkAndAnnounceNouveaute } = require('../services/changelog');
const { startReportCleanup } = require('../services/voiceChat/report');
const { createLogger } = require('../logger');

const log = createLogger('bot');

module.exports = {
  name: Events.ClientReady,
  once: true,

  async execute(client) {
    log.info(`Connecté en tant que ${client.user.tag}`);
    log.info(`Prêt ! Présent sur ${client.guilds.cache.size} serveur(s)`);

    startReportCleanup();

    try {
      await checkAndAnnounceNouveaute(client);
    } catch (err) {
      log.error("Échec de l'annonce des nouveautés :", err);
    }
  },
};
