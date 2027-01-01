// ============================================================
// setup-role-panel.js — Crée automatiquement le panneau de
// rôles-réactions avec une liste de jeux prédéfinie.
// Usage : node scripts/setup-role-panel.js
// ============================================================

const { DISCORD_TOKEN: TOKEN, GUILD_ID } = require('../src/config');
const { Client, GatewayIntentBits } = require('discord.js');
const { saveRoleReactions, buildRoleReactEmbed } = require('../src/services/roleReactions');

const CHANNEL_ID = '1522676435590971423';

// Liste des jeux à configurer : { label, emoji }
const GAMES = [
  { label: 'League of Legends', emoji: '⚔️' },
  { label: 'Valorant', emoji: '🎯' },
  { label: 'Fortnite', emoji: '🪂' },
  { label: 'Minecraft', emoji: '⛏️' },
  { label: 'Meccha Chameleon', emoji: '🦎' },
];

const client = new Client({
  intents: [GatewayIntentBits.Guilds],
});

client.once('clientReady', async () => {
  try {
    const guild = await client.guilds.fetch(GUILD_ID);
    await guild.roles.fetch();
    const channel = await client.channels.fetch(CHANNEL_ID);

    const config = { channelId: CHANNEL_ID, messageId: null, roles: {} };

    for (const game of GAMES) {
      let role = guild.roles.cache.find((r) => r.name.toLowerCase() === game.label.toLowerCase());
      if (!role) {
        role = await guild.roles.create({
          name: game.label,
          mentionable: false,
          reason: 'Création automatique pour le panneau de rôles-réactions',
        });
        console.log(`✅ Rôle créé : ${game.label}`);
      } else {
        console.log(`ℹ️ Rôle existant réutilisé : ${game.label}`);
      }
      config.roles[game.emoji] = { roleId: role.id, label: game.label };
    }

    const message = await channel.send({ embeds: [buildRoleReactEmbed(config)] });

    for (const game of GAMES) {
      await message.react(game.emoji);
    }

    config.messageId = message.id;
    await saveRoleReactions(config);

    console.log('✅ Panneau de rôles-réactions créé avec succès dans le salon', CHANNEL_ID);
  } catch (err) {
    console.error('❌ Erreur :', err.message);
  } finally {
    client.destroy();
    process.exit(0);
  }
});

client.login(TOKEN);
