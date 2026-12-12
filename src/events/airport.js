// ============================================================
// Événements liés au système d'accueil / départ (/aéroport)
// ============================================================

const { Events } = require('discord.js');
const { handleMemberEvent, handleChannelDelete, handleChannelCreate } = require('../services/airport');

module.exports = [
  { name: Events.GuildMemberAdd, execute: (member) => handleMemberEvent(member, 'arrivee') },
  { name: Events.GuildMemberRemove, execute: (member) => handleMemberEvent(member, 'depart') },
  { name: Events.ChannelDelete, execute: (channel) => handleChannelDelete(channel) },
  { name: Events.ChannelCreate, execute: (channel) => handleChannelCreate(channel) },
];
