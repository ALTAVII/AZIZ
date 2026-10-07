// ============================================================
// announce-changelog.js — Publie manuellement l'annonce de la dernière
// version du CHANGELOG dans #logs (si elle n'a pas déjà été annoncée).
// Usage : node scripts/announce-changelog.js
// ============================================================

const { DISCORD_TOKEN } = require('../src/config');
const { Client, GatewayIntentBits } = require('discord.js');
const { checkAndAnnounceNouveaute } = require('../src/services/changelog');

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

client.once('clientReady', async () => {
  try {
    await checkAndAnnounceNouveaute(client);
  } finally {
    await client.destroy();
    process.exit(0);
  }
});

client.login(DISCORD_TOKEN);
