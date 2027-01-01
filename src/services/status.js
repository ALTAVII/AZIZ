// ============================================================
// status.js — Statut affiché sous le nom du bot
// « Regarde N serveurs » par défaut, ou le jeu en cours (/jouer).
// ============================================================

const { ActivityType } = require('discord.js');
const playing = require('./playing');

/**
 * Discord écrit lui-même « Regarde » (ActivityType.Watching), dans la langue de chacun.
 * @param {number} guildCount
 */
function buildActivity(guildCount) {
  const session = playing.get();
  if (session) {
    return { name: session.gameName, type: ActivityType.Playing, state: `Joué par ${session.username}` };
  }
  return { name: `${guildCount} serveur${guildCount > 1 ? 's' : ''}`, type: ActivityType.Watching };
}

/** @param {import('discord.js').Client} client */
function refreshStatus(client) {
  client.user.setActivity(buildActivity(client.guilds.cache.size));
}

module.exports = { buildActivity, refreshStatus };
