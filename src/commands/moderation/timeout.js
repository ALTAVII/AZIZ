const { SlashCommandBuilder, MessageFlags, PermissionFlagsBits } = require('discord.js');
const { NO_REASON, buildSanctionEmbed, tryDm } = require('../../services/moderation');
const { createLogger } = require('../../logger');

const log = createLogger('timeout');

// /timeout @user duree raison — Exclut temporairement un utilisateur
module.exports = {
  access: { mod: PermissionFlagsBits.ModerateMembers },
  data: new SlashCommandBuilder()
    .setName('timeout')
    .setDescription('Exclut temporairement un utilisateur (timeout)')
    .addUserOption((option) =>
      option.setName('utilisateur').setDescription("L'utilisateur à mettre en timeout").setRequired(true),
    )
    .addIntegerOption((option) =>
      option.setName('duree').setDescription('Durée en minutes').setRequired(true).setMinValue(1),
    )
    .addStringOption((option) => option.setName('raison').setDescription('La raison du timeout').setRequired(false)),

  async execute(interaction) {
    const targetUser = interaction.options.getUser('utilisateur');
    const duration = interaction.options.getInteger('duree');
    const reason = interaction.options.getString('raison') || NO_REASON;

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      const member = await interaction.guild.members.fetch(targetUser.id);

      if (!member.moderatable) {
        return interaction.editReply({
          content: `❌ Je n'ai pas les permissions nécessaires pour timeout **${targetUser.tag}**.`,
        });
      }

      // Le temps doit être en millisecondes (jusqu'à 28 jours)
      await member.timeout(duration * 60 * 1000, `Timeout par ${interaction.user.tag} - Raison: ${reason}`);

      await tryDm(
        targetUser,
        buildSanctionEmbed({
          color: '#FFA500',
          title: '⏱️ Timeout',
          description: `Vous avez été mis en timeout sur le serveur **${interaction.guild.name}** pour **${duration} minutes**.`,
          reason,
        }),
        'timeout',
      );

      await interaction.editReply({
        content: `✅ **${targetUser.tag}** a été mis en timeout pour ${duration} minute(s).\nRaison: ${reason}`,
      });
    } catch (error) {
      log.error('Erreur :', error);
      await interaction.editReply({
        content: `❌ Erreur lors de l'application du timeout sur ${targetUser.tag}.`,
      });
    }
  },
};
