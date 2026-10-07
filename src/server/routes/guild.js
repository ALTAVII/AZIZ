const express = require('express');
const { ChannelType } = require('discord.js');
const { GUILD_ID } = require('../../config');
const { createLogger } = require('../../logger');

const log = createLogger('API Guild');

/**
 * Données du serveur pour alimenter les listes déroulantes du dashboard.
 * @param {import('discord.js').Client} client
 */
function createGuildRouter(client) {
  const router = express.Router();

  router.get('/channels', async (req, res) => {
    try {
      const guild = await client.guilds.fetch(GUILD_ID);
      const channels = guild.channels.cache.filter((c) => c.type === ChannelType.GuildText);
      res.json(channels.map((c) => ({ id: c.id, name: c.name })));
    } catch (err) {
      log.error('Erreur salons :', err);
      res.status(500).json({ error: 'Impossible de récupérer les salons' });
    }
  });

  router.get('/roles', async (req, res) => {
    try {
      const guild = await client.guilds.fetch(GUILD_ID);
      res.json(guild.roles.cache.map((r) => ({ id: r.id, name: r.name, color: r.hexColor })));
    } catch (err) {
      log.error('Erreur rôles :', err);
      res.status(500).json({ error: 'Impossible de récupérer les rôles' });
    }
  });

  return router;
}

module.exports = { createGuildRouter };
