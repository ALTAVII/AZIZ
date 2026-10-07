const { SlashCommandBuilder, MessageFlags, PermissionFlagsBits } = require('discord.js');
const { NO_REASON } = require('../../services/moderation');
const { createLogger } = require('../../logger');

const log = createLogger('unban');

// /unban id raison — Débannit un utilisateur avec son ID
module.exports = {
  access: { mod: PermissionFlagsBits.BanMembers },
  data: new SlashCommandBuilder()
    .setName('unban')
    .setDescription('Débannit un utilisateur du serveur (avec son ID)')
    .addStringOption((option) =>
      option.setName('id').setDescription("L'ID de l'utilisateur à débannir").setRequired(true),
    )
    .addStringOption((option) =>
      option.setName('raison').setDescription('La raison du débannissement').setRequired(false),
    ),

  async execute(interaction) {
    const userId = interaction.options.getString('id');
    const reason = interaction.options.getString('raison') || NO_REASON;

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      await interaction.guild.members.unban(userId, `Débanni par ${interaction.user.tag} - Raison: ${reason}`);
      await interaction.editReply({
        content: `✅ L'utilisateur avec l'ID **${userId}** a été débanni avec succès.\nRaison: ${reason}`,
      });
    } catch (error) {
      log.error('Erreur :', error);
      await interaction.editReply({
        content: `❌ Erreur lors du débannissement. Vérifiez que l'ID **${userId}** est valide et que cet utilisateur est bien banni.`,
      });
    }
  },
};
