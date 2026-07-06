require('dotenv').config();
const { Client, GatewayIntentBits, EmbedBuilder } = require('discord.js');
const fs = require('fs');
const path = require('path');

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

function parseChangelog() {
  const CHANGELOG_FILE = path.join(__dirname, 'CHANGELOG.md');
  const content = fs.readFileSync(CHANGELOG_FILE, 'utf-8');
  const entries = [];
  const blocks = content.split(/^## /m).slice(1);
  for (const block of blocks) {
    const [headerLine, ...rest] = block.split('\n');
    const match = headerLine.match(/^([^\s]+)\s*-\s*(.*?)(?:\s+par\s+(.+))?$/i);
    if (!match) continue;
    const [, version, date, author] = match;
    const items = rest
      .filter((line) => line.trim().startsWith('-'))
      .map((line) => line.trim().replace(/^-\s*/, ''));
    entries.push({ version: version.trim(), date: date.trim(), author: author ? author.trim() : null, items });
  }
  return entries;
}

client.once('ready', async () => {
  const entries = parseChangelog();
  const latest = entries[0];
  const logConfig = JSON.parse(fs.readFileSync(path.join(__dirname, 'logConfig.json')));
  
  if (logConfig.lastAnnouncedVersion === latest.version) {
     process.exit(0);
  }

  try {
    const logChannel = await client.channels.fetch(logConfig.logChannelId);
    const embed = new EmbedBuilder()
      .setTitle(`🚀 Nouveauté — v${latest.version}`)
      .setDescription(latest.items.length > 0 ? latest.items.map((i) => `• ${i}`).join('\n') : 'Mise à jour du bot.')
      .setColor(0x5865f2)
      .setTimestamp();

    if (latest.author) {
      embed.setFooter({ text: `Publié le ${latest.date} par ${latest.author}` });
    } else {
      embed.setFooter({ text: `Publié le ${latest.date}` });
    }

    await logChannel.send({ embeds: [embed] });
    
    logConfig.lastAnnouncedVersion = latest.version;
    fs.writeFileSync(path.join(__dirname, 'logConfig.json'), JSON.stringify(logConfig, null, 2));
  } catch (err) {
    console.error('Erreur:', err);
  }
  
  process.exit(0);
});

client.login(process.env.DISCORD_TOKEN);
