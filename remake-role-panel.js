require('dotenv').config();

const { Client, GatewayIntentBits, EmbedBuilder } = require('discord.js');
const fs = require('fs');
const path = require('path');

const TOKEN    = process.env.DISCORD_TOKEN;
const ROLE_REACTIONS_FILE = path.join(__dirname, 'roleReactions.json');

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

client.once('clientReady', async () => {
  try {
    const config = JSON.parse(fs.readFileSync(ROLE_REACTIONS_FILE, 'utf-8'));
    if (!config.channelId) {
      console.error('❌ Aucun channelId trouvé dans roleReactions.json.');
      process.exit(1);
    }

    const channel = await client.channels.fetch(config.channelId);

    const description = Object.entries(config.roles)
      .map(([emoji, data]) => `${emoji}  —  **${data.label}**`)
      .join('\n');

    const embed = new EmbedBuilder()
      .setTitle('🎮 Rôles par jeu')
      .setDescription(`Réagis avec l'emoji correspondant à un jeu pour obtenir le rôle associé (et retire ta réaction pour le retirer) !\n\n${description}`)
      .setColor(0x5865f2);

    const message = await channel.send({ embeds: [embed] });

    for (const emoji of Object.keys(config.roles)) {
      await message.react(emoji);
    }

    config.messageId = message.id;
    fs.writeFileSync(ROLE_REACTIONS_FILE, JSON.stringify(config, null, 2), 'utf-8');

    console.log(`✅ Nouveau message envoyé : ${message.id} (ancien : 1522685116780908628)`);
  } catch (err) {
    console.error('❌ Erreur :', err.message);
  } finally {
    client.destroy();
    process.exit(0);
  }
});

client.login(TOKEN);
