// ============================================================
// status.js — Statut affiché sous le nom du bot
// « Anime N serveurs » par défaut, ou le jeu en cours (/jouer).
// ============================================================

const { ActivityType } = require('discord.js');
const playing = require('./playing');

/**
 * Statut personnalisé : Discord affiche `state` tel quel, sans ajouter de verbe (« Regarde », « Joue à »…).
 * @param {number} guildCount
 */
function buildActivity(guildCount) {
  const session = playing.get();
  if (session) {
    return { name: session.gameName, type: ActivityType.Playing, state: `Joué par ${session.username}` };
  }
  return {
    name: 'Custom Status',
    type: ActivityType.Custom,
    state: `Anime ${guildCount} serveur${guildCount > 1 ? 's' : ''}`,
  };
}

/** @param {import('discord.js').Client} client */
function refreshStatus(client) {
  client.user.setActivity(buildActivity(client.guilds.cache.size));
}

module.exports = { buildActivity, refreshStatus };
