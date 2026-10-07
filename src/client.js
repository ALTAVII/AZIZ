// ============================================================
// client.js — Création du client Discord
//
// MessageContent est un intent PRIVILÉGIÉ (à activer dans discord.com/developers
// → ton app → Bot → Privileged Gateway Intents) : il sert à lire la réponse de
// l'admin dans /personnalisation.
// ============================================================

const { Client, GatewayIntentBits, Partials } = require('discord.js');

function createClient() {
  return new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.GuildVoiceStates, // Requis pour mute/unmute vocal
      GatewayIntentBits.GuildMessageReactions, // Requis pour les rôles-réactions
      GatewayIntentBits.DirectMessages,
      GatewayIntentBits.MessageContent, // Intent privilégié
    ],
    // Nécessaires pour recevoir les DMs et les réactions sur d'anciens messages en v14
    partials: [Partials.Channel, Partials.Message, Partials.Reaction, Partials.User],
  });
}

module.exports = { createClient };
