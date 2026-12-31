// ============================================================
// client.js — Création du client Discord
//
// MessageContent et GuildMembers sont des intents PRIVILÉGIÉS (à activer dans
// discord.com/developers → ton app → Bot → Privileged Gateway Intents) :
// - MessageContent sert à lire la réponse de l'admin dans /personnalisation et « @Aziz viens » ;
// - GuildMembers sert à recevoir les arrivées et départs (/aéroport).
// ============================================================

const { Client, GatewayIntentBits, Partials } = require('discord.js');

function createClient() {
  return new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMembers, // Intent privilégié (arrivées / départs)
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.GuildVoiceStates, // Requis pour mute/unmute vocal et la discussion vocale
      GatewayIntentBits.GuildMessageReactions, // Requis pour les rôles-réactions
      GatewayIntentBits.DirectMessages,
      GatewayIntentBits.MessageContent, // Intent privilégié
    ],
    // Nécessaires pour recevoir les DMs et les réactions sur d'anciens messages en v14
    partials: [Partials.Channel, Partials.Message, Partials.Reaction, Partials.User],
  });
}

module.exports = { createClient };
