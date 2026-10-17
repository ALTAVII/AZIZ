const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { loadRoleReactions, updateRoleReactions, buildRoleReactEmbed } = require('../../services/roleReactions');

// /rolereact-remove emoji — Retire un jeu du panneau
module.exports = {
  access: 'admin',
  data: new SlashCommandBuilder()
    .setName('rolereact-remove')
    .setDescription('Retire un jeu du panneau de rôles-réactions')
    .addStringOption((option) => option.setName('emoji').setDescription("L'emoji du jeu à retirer").setRequired(true)),

  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const emoji = interaction.options.getString('emoji');

    if (!loadRoleReactions(interaction.guildId).roles[emoji]) {
      return interaction.editReply({ content: `❌ Aucun jeu n'est associé à ${emoji}.` });
    }

    const config = updateRoleReactions((current) => {
      delete current.roles[emoji];
    }, interaction.guildId);

    try {
      const channel = await interaction.client.channels.fetch(config.channelId);
      const message = await channel.messages.fetch(config.messageId);
      await message.edit({ embeds: [buildRoleReactEmbed(config)] });
      const reaction = message.reactions.cache.get(emoji);
      if (reaction) await reaction.remove();
    } catch (err) {
      return interaction.editReply({ content: `❌ Impossible de mettre à jour le panneau : ${err.message}` });
    }

    await interaction.editReply({ content: `✅ ${emoji} retiré du panneau.` });
  },
};
