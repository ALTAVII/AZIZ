// ============================================================
// add-role-game.js — Ajoute un jeu au panneau de rôles-réactions
// existant (configuration dans la base).
// Usage : node scripts/add-role-game.js "Nom du jeu" "emoji"
// ============================================================

const { DISCORD_TOKEN: TOKEN, GUILD_ID } = require('../src/config');
const { Client, GatewayIntentBits } = require('discord.js');
const { loadRoleReactions, updateRoleReactions, buildRoleReactEmbed } = require('../src/services/roleReactions');

const label = process.argv[2];
const emoji = process.argv[3];

if (!label || !emoji) {
  console.error('Usage : node scripts/add-role-game.js "Nom du jeu" "emoji"');
  process.exit(1);
}

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

client.once('clientReady', async () => {
  try {
    const existing = await loadRoleReactions();
    if (!existing.messageId || !existing.channelId) {
      console.error('❌ Aucun panneau existant trouvé dans la base.');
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

    const config = await updateRoleReactions((current) => {
      current.roles[emoji] = { roleId: role.id, label };
    });

    const channel = await client.channels.fetch(config.channelId);
    const message = await channel.messages.fetch(config.messageId);
    await message.edit({ embeds: [buildRoleReactEmbed(config)] });
    await message.react(emoji);

    console.log(`✅ ${label} (${emoji}) ajouté au panneau.`);
  } catch (err) {
    console.error('❌ Erreur :', err.message);
  } finally {
    client.destroy();
    process.exit(0);
  }
});

client.login(TOKEN);
