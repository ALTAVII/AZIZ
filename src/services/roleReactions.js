// ============================================================
// roleReactions.js — Configuration et affichage du panneau de rôles-réactions
// Structure : { channelId, messageId, roles: { emoji: { roleId, label } } }
// ============================================================

const { EmbedBuilder } = require('discord.js');
const { ROLE_REACTIONS_FILE } = require('../config');
const { createJsonStore } = require('../utils/jsonStore');

const store = createJsonStore(ROLE_REACTIONS_FILE, () => ({ channelId: null, messageId: null, roles: {} }));

/**
 * Construit l'embed listant les jeux disponibles et leur emoji.
 * @param {{ roles: Record<string, { label: string }> }} config
 * @returns {EmbedBuilder}
 */
function buildRoleReactEmbed(config) {
  const entries = Object.entries(config.roles);
  const description = entries.length
    ? entries.map(([emoji, data]) => `${emoji}  —  **${data.label}**`).join('\n')
    : 'Aucun jeu configuré pour le moment.';

  return new EmbedBuilder()
    .setTitle('🎮 Rôles par jeu')
    .setDescription(
      `Réagis avec l'emoji correspondant à un jeu pour obtenir le rôle associé (et retire ta réaction pour le retirer) !\n\n${description}`,
    )
    .setColor(0x5865f2);
}

module.exports = {
  loadRoleReactions: store.load,
  saveRoleReactions: store.save,
  updateRoleReactions: store.update,
  buildRoleReactEmbed,
};
