// ============================================================
// Rôles-réactions : attribution / retrait automatique du rôle
// selon la réaction ajoutée / retirée sur le panneau.
// ============================================================

const { GUILD_ID } = require('../config');
const { loadRoleReactions } = require('../services/roleReactions');
const { createLogger } = require('../logger');

const log = createLogger('rolereact');

/**
 * @param {import('discord.js').MessageReaction} reaction
 * @param {import('discord.js').User} user
 * @param {'add' | 'remove'} action
 */
async function handleRoleReaction(reaction, user, action) {
  if (user.bot) return;

  const config = loadRoleReactions();
  if (!config.messageId || reaction.message.id !== config.messageId) return;

  // Résoudre les partials (réaction/message non mis en cache)
  try {
    if (reaction.partial) await reaction.fetch();
  } catch (err) {
    log.debug(`Réaction partielle non résolue : ${err.message}`);
    return;
  }

  const emojiKey = reaction.emoji.id ? `<:${reaction.emoji.name}:${reaction.emoji.id}>` : reaction.emoji.name;
  const roleEntry = config.roles[emojiKey];
  if (!roleEntry) return;

  try {
    const guild = reaction.message.client.guilds.cache.get(GUILD_ID);
    const member = await guild.members.fetch(user.id);
    if (action === 'add') {
      await member.roles.add(roleEntry.roleId);
    } else {
      await member.roles.remove(roleEntry.roleId);
    }
  } catch (err) {
    log.error('Erreur lors de la mise à jour du rôle :', err);
  }
}

module.exports = [
  { name: 'messageReactionAdd', execute: (reaction, user) => handleRoleReaction(reaction, user, 'add') },
  { name: 'messageReactionRemove', execute: (reaction, user) => handleRoleReaction(reaction, user, 'remove') },
];
