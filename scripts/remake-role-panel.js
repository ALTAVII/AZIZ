// ============================================================
// remake-role-panel.js — Renvoie un nouveau message de panneau de
// rôles-réactions dans le salon configuré (configuration dans la base).
// Usage : node scripts/remake-role-panel.js
// ============================================================

const { DISCORD_TOKEN: TOKEN } = require('../src/config');
const { Client, GatewayIntentBits } = require('discord.js');
const { loadRoleReactions, updateRoleReactions, buildRoleReactEmbed } = require('../src/services/roleReactions');

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

client.once('clientReady', async () => {
  try {
    const config = await loadRoleReactions();
    if (!config.channelId) {
      console.error('❌ Aucun channelId trouvé dans la base.');
      process.exit(1);
    }

    const previousMessageId = config.messageId;
    const channel = await client.channels.fetch(config.channelId);
    const message = await channel.send({ embeds: [buildRoleReactEmbed(config)] });

    for (const emoji of Object.keys(config.roles)) {
      await message.react(emoji);
    }

    await updateRoleReactions((current) => {
      current.messageId = message.id;
    });

    console.log(`✅ Nouveau message envoyé : ${message.id} (ancien : ${previousMessageId})`);
  } catch (err) {
    console.error('❌ Erreur :', err.message);
  } finally {
    client.destroy();
    process.exit(0);
  }
});

client.login(TOKEN);
