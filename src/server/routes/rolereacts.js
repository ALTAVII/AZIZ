const express = require('express');
const { loadRoleReactions, updateRoleReactions, buildRoleReactEmbed } = require('../../services/roleReactions');
const { createLogger } = require('../../logger');

const log = createLogger('API RoleReacts');

/**
 * @param {import('discord.js').Client} client
 */
function createRoleReactsRouter(client) {
  const router = express.Router();

  router.get('/', (req, res) => {
    res.json(loadRoleReactions());
  });

  router.post('/setup', async (req, res) => {
    try {
      const { channelId } = req.body;
      const channel = await client.channels.fetch(channelId);
      if (!channel) return res.status(404).json({ error: 'Salon introuvable' });

      const message = await channel.send({ embeds: [buildRoleReactEmbed(loadRoleReactions())] });

      const config = updateRoleReactions((current) => {
        current.channelId = channelId;
        current.messageId = message.id;
      });

      // Réagir avec les emojis existants
      for (const emoji of Object.keys(config.roles)) {
        try {
          await message.react(emoji);
        } catch (err) {
          log.warn(`Emoji ignoré (${emoji}) : ${err.message}`);
        }
      }

      res.json(config);
    } catch (error) {
      log.error('Erreur setup :', error);
      res.status(500).json({ error: 'Impossible de configurer le panneau' });
    }
  });

  router.post('/roles', async (req, res) => {
    try {
      const { emoji, roleId, label } = req.body;

      const existing = loadRoleReactions();
      if (!existing.messageId || !existing.channelId) {
        return res.status(400).json({ error: "Aucun panneau configuré. Veuillez d'abord setup le panneau." });
      }

      const config = updateRoleReactions((current) => {
        current.roles[emoji] = { roleId, label };
      });

      const channel = await client.channels.fetch(config.channelId);
      const message = await channel.messages.fetch(config.messageId);
      await message.edit({ embeds: [buildRoleReactEmbed(config)] });
      await message.react(emoji);

      res.json(config);
    } catch (error) {
      log.error('Erreur ajout :', error);
      res.status(500).json({ error: "Erreur lors de l'ajout" });
    }
  });

  router.delete('/roles', async (req, res) => {
    try {
      const { emoji } = req.body;
      let config = loadRoleReactions();

      if (config.roles[emoji]) {
        config = updateRoleReactions((current) => {
          delete current.roles[emoji];
        });

        if (config.channelId && config.messageId) {
          try {
            const channel = await client.channels.fetch(config.channelId);
            const message = await channel.messages.fetch(config.messageId);
            await message.edit({ embeds: [buildRoleReactEmbed(config)] });
            const reaction = message.reactions.cache.get(emoji);
            if (reaction) await reaction.remove();
          } catch (err) {
            log.error(`Panneau introuvable pour maj suppression : ${err.message}`);
          }
        }
      }

      res.json(config);
    } catch (error) {
      log.error('Erreur suppression :', error);
      res.status(500).json({ error: 'Erreur lors de la suppression' });
    }
  });

  return router;
}

module.exports = { createRoleReactsRouter };
