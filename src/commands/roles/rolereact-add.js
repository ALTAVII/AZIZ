const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { loadRoleReactions, updateRoleReactions, buildRoleReactEmbed } = require('../../services/roleReactions');

// /rolereact-add emoji role label — Ajoute un jeu au panneau
module.exports = {
  access: 'admin',
  data: new SlashCommandBuilder()
    .setName('rolereact-add')
    .setDescription('Ajoute un jeu (emoji + rôle) au panneau de rôles-réactions')
    .addStringOption((option) =>
      option.setName('emoji').setDescription("L'emoji à associer (ex: 🎮)").setRequired(true),
    )
    .addRoleOption((option) => option.setName('role').setDescription('Le rôle à attribuer').setRequired(true))
    .addStringOption((option) =>
      option.setName('label').setDescription('Le nom du jeu affiché (ex: GTA V)').setRequired(true),
    ),

  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (!loadRoleReactions(interaction.guildId).messageId) {
      return interaction.editReply({
        content: "❌ Aucun panneau n'existe encore. Utilise `/rolereact-setup` d'abord.",
      });
    }

    const emoji = interaction.options.getString('emoji');
    const role = interaction.options.getRole('role');
    const label = interaction.options.getString('label');

    const config = updateRoleReactions((current) => {
      current.roles[emoji] = { roleId: role.id, label };
    }, interaction.guildId);

    try {
      const channel = await interaction.client.channels.fetch(config.channelId);
      const message = await channel.messages.fetch(config.messageId);
      await message.edit({ embeds: [buildRoleReactEmbed(config)] });
      await message.react(emoji);
    } catch (err) {
      return interaction.editReply({ content: `❌ Impossible de mettre à jour le panneau : ${err.message}` });
    }

    await interaction.editReply({ content: `✅ **${label}** (${emoji}) ajouté — associé au rôle <@&${role.id}>.` });
  },
};
