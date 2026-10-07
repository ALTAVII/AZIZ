// ============================================================
// setup-log-channel.js — Crée la catégorie "▬▬▬🤖 BOT ▬▬▬" et
// le salon #logs, puis sauvegarde son ID dans logConfig.json
// Usage : node scripts/setup-log-channel.js
// ============================================================

const { DISCORD_TOKEN: TOKEN, GUILD_ID } = require('../src/config');
const { Client, GatewayIntentBits, ChannelType, PermissionFlagsBits } = require('discord.js');
const { updateLogConfig } = require('../src/services/logConfig');

const CATEGORY_NAME = '▬▬▬🤖 BOT ▬▬▬';
const CHANNEL_NAME = 'logs';

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

client.once('clientReady', async () => {
  try {
    const guild = await client.guilds.fetch(GUILD_ID);
    await guild.channels.fetch();

    let category = guild.channels.cache.find((c) => c.type === ChannelType.GuildCategory && c.name === CATEGORY_NAME);
    if (!category) {
      category = await guild.channels.create({
        name: CATEGORY_NAME,
        type: ChannelType.GuildCategory,
      });
      console.log(`✅ Catégorie créée : ${CATEGORY_NAME}`);
    } else {
      console.log(`ℹ️ Catégorie existante réutilisée : ${CATEGORY_NAME}`);
    }

    let channel = guild.channels.cache.find(
      (c) => c.type === ChannelType.GuildText && c.name === CHANNEL_NAME && c.parentId === category.id,
    );
    if (!channel) {
      channel = await guild.channels.create({
        name: CHANNEL_NAME,
        type: ChannelType.GuildText,
        parent: category.id,
        permissionOverwrites: [
          {
            id: guild.roles.everyone.id,
            deny: [PermissionFlagsBits.SendMessages],
          },
        ],
      });
      console.log(`✅ Salon créé : #${CHANNEL_NAME}`);
    } else {
      console.log(`ℹ️ Salon existant réutilisé : #${CHANNEL_NAME}`);
    }

    updateLogConfig((config) => {
      config.logChannelId = channel.id;
    });
    console.log(`✅ logConfig.json mis à jour avec le salon ${channel.id}`);
  } catch (err) {
    console.error('❌ Erreur :', err.message);
  } finally {
    client.destroy();
    process.exit(0);
  }
});

client.login(TOKEN);
