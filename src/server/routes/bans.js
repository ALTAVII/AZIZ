const express = require('express');
const { GUILD_ID } = require('../../config');
const { createLogger } = require('../../logger');

const log = createLogger('API Bans');

/**
 * @param {import('discord.js').Client} client
 */
function createBansRouter(client) {
  const router = express.Router();

  router.get('/', async (req, res) => {
    try {
      const guild = await client.guilds.fetch(GUILD_ID);
      const bans = await guild.bans.fetch();

      // Ne garder que les bans effectués via la commande /ban du bot (qui commencent par 'Banni par ')
      const botBans = bans.filter((ban) => ban.reason && ban.reason.startsWith('Banni par '));

      res.json(
        botBans.map((ban) => ({
          userId: ban.user.id,
          username: ban.user.username,
          avatar: ban.user.displayAvatarURL(),
          reason: ban.reason,
        })),
      );
    } catch (error) {
      log.error('Erreur fetch bans :', error);
      res.status(500).json({ error: 'Impossible de récupérer les bans' });
    }
  });

  router.delete('/:id', async (req, res) => {
    try {
      const guild = await client.guilds.fetch(GUILD_ID);
      await guild.members.unban(req.params.id, `Débanni via le Dashboard par ${req.user.username}`);
      res.json({ success: true });
    } catch (error) {
      log.error('Erreur unban :', error);
      res.status(500).json({ error: "Impossible de débannir l'utilisateur" });
    }
  });

  return router;
}

module.exports = { createBansRouter };
