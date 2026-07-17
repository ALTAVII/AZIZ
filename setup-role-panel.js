// ============================================================
// setup-role-panel.js — Crée automatiquement le panneau de
// rôles-réactions avec une liste de jeux prédéfinie.
// Usage : node setup-role-panel.js
// ============================================================

require('dotenv').config();

const { Client, GatewayIntentBits, EmbedBuilder } = require('discord.js');
const fs = require('fs');
const path = require('path');

const TOKEN     = process.env.DISCORD_TOKEN;
const GUILD_ID  = process.env.GUILD_ID;
const CHANNEL_ID = '1522676435590971423';

const ROLE_REACTIONS_FILE = path.join(__dirname, 'roleReactions.json');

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

    const description = Object.entries(config.roles)
      .map(([emoji, data]) => `${emoji}  —  **${data.label}**`)
      .join('\n');

    const embed = new EmbedBuilder()
      .setTitle('🎮 Rôles par jeu')
      .setDescription(`Réagis avec l'emoji correspondant à un jeu pour obtenir le rôle associé (et retire ta réaction pour le retirer) !\n\n${description}`)
      .setColor(0x5865f2);

    const message = await channel.send({ embeds: [embed] });

    for (const game of GAMES) {
      await message.react(game.emoji);
    }

    config.messageId = message.id;
    fs.writeFileSync(ROLE_REACTIONS_FILE, JSON.stringify(config, null, 2), 'utf-8');

    console.log('✅ Panneau de rôles-réactions créé avec succès dans le salon', CHANNEL_ID);
  } catch (err) {
    console.error('❌ Erreur :', err.message);
  } finally {
    client.destroy();
    process.exit(0);
  }
});

client.login(TOKEN);
