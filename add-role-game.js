// ============================================================
// add-role-game.js — Ajoute un jeu au panneau de rôles-réactions
// existant (config roleReactions.json).
// Usage : node add-role-game.js "Nom du jeu" "emoji"
// ============================================================

require('dotenv').config();

const { Client, GatewayIntentBits, EmbedBuilder } = require('discord.js');
const fs = require('fs');
const path = require('path');

const TOKEN    = process.env.DISCORD_TOKEN;
const GUILD_ID = process.env.GUILD_ID;

const ROLE_REACTIONS_FILE = path.join(__dirname, 'roleReactions.json');

const label = process.argv[2];
const emoji = process.argv[3];

if (!label || !emoji) {
  console.error('Usage : node add-role-game.js "Nom du jeu" "emoji"');
  process.exit(1);
}

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

client.once('clientReady', async () => {
  try {
    const config = JSON.parse(fs.readFileSync(ROLE_REACTIONS_FILE, 'utf-8'));
    if (!config.messageId || !config.channelId) {
      console.error('❌ Aucun panneau existant trouvé dans roleReactions.json.');
      process.exit(1);
    }

    const guild = await client.guilds.fetch(GUILD_ID);
    await guild.roles.fetch();

    let role = guild.roles.cache.find((r) => r.name.toLowerCase() === label.toLowerCase());
    if (!role) {
      role = await guild.roles.create({
        name: label,
        mentionable: false,
        reason: 'Ajout automatique au panneau de rôles-réactions',
      });
      console.log(`✅ Rôle créé : ${label}`);
    } else {
      console.log(`ℹ️ Rôle existant réutilisé : ${label}`);
    }

    config.roles[emoji] = { roleId: role.id, label };

    const description = Object.entries(config.roles)
      .map(([em, data]) => `${em}  —  **${data.label}**`)
      .join('\n');

    const embed = new EmbedBuilder()
      .setTitle('🎮 Rôles par jeu')
      .setDescription(`Réagis avec l'emoji correspondant à un jeu pour obtenir le rôle associé (et retire ta réaction pour le retirer) !\n\n${description}`)
      .setColor(0x5865f2);

    const channel = await client.channels.fetch(config.channelId);
    const message = await channel.messages.fetch(config.messageId);
    await message.edit({ embeds: [embed] });
    await message.react(emoji);

    fs.writeFileSync(ROLE_REACTIONS_FILE, JSON.stringify(config, null, 2), 'utf-8');

    console.log(`✅ ${label} (${emoji}) ajouté au panneau.`);
  } catch (err) {
    console.error('❌ Erreur :', err.message);
  } finally {
    client.destroy();
    process.exit(0);
  }
});

client.login(TOKEN);
