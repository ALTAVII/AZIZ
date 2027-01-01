// ============================================================
// Événements qui mettent à jour le statut du bot (nombre de serveurs)
// ============================================================

const { Events } = require('discord.js');
const { refreshStatus } = require('../services/status');

module.exports = [
  { name: Events.ClientReady, execute: (client) => refreshStatus(client) },
  { name: Events.GuildCreate, execute: (guild) => refreshStatus(guild.client) },
  { name: Events.GuildDelete, execute: (guild) => refreshStatus(guild.client) },
];
