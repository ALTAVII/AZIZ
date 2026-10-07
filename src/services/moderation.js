// ============================================================
// moderation.js — Utilitaires partagés par les commandes de modération
// ============================================================

const { EmbedBuilder } = require('discord.js');
const { createLogger } = require('../logger');

const log = createLogger('moderation');

const NO_REASON = 'Aucune raison spécifiée';

/**
 * Construit l'embed envoyé en DM à l'utilisateur sanctionné.
 * @param {{ color: string, title: string, description: string, reason?: string }} options
 */
function buildSanctionEmbed({ color, title, description, reason }) {
  const embed = new EmbedBuilder().setColor(color).setTitle(title).setDescription(description).setTimestamp();
  if (reason) embed.addFields({ name: 'Raison', value: reason });
  return embed;
}

/**
 * Tente d'envoyer un DM sans jamais lever d'erreur (DMs fermés, utilisateur parti…).
 * @param {import('discord.js').User} user
 * @param {EmbedBuilder} embed
 * @param {string} label Type de sanction, pour les logs
 * @returns {Promise<boolean>} true si le DM a été envoyé
 */
async function tryDm(user, embed, label) {
  try {
    await user.send({ embeds: [embed] });
    return true;
  } catch (err) {
    log.warn(`Impossible d'envoyer un DM de ${label} à ${user.tag} : ${err.message}`);
    return false;
  }
}

module.exports = { NO_REASON, buildSanctionEmbed, tryDm };
