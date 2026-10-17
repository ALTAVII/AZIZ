const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { loadRoleReactions, updateRoleReactions, buildRoleReactEmbed } = require('../../services/roleReactions');
const { createLogger } = require('../../logger');

const log = createLogger('rolereact');

// /rolereact-setup — Crée (ou recrée) le panneau de rôles-réactions dans le salon courant
module.exports = {
  access: 'admin',
  data: new SlashCommandBuilder()
    .setName('rolereact-setup')
    .setDescription('Crée le panneau de rôles par jeu dans ce salon'),

  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const config = loadRoleReactions(interaction.guildId);
    const message = await interaction.channel.send({ embeds: [buildRoleReactEmbed(config)] });

    // Réagir avec les emojis déjà configurés (au cas où le panneau est recréé)
    for (const emoji of Object.keys(config.roles)) {
      try {
        await message.react(emoji);
      } catch (err) {
        log.warn(`Emoji ignoré (${emoji}) : ${err.message}`);
      }
    }

    updateRoleReactions((current) => {
      current.channelId = message.channel.id;
      current.messageId = message.id;
    }, interaction.guildId);

    await interaction.editReply({ content: '✅ Panneau de rôles-réactions créé dans ce salon.' });
  },
};
