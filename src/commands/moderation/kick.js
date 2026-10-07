const { SlashCommandBuilder, MessageFlags, PermissionFlagsBits } = require('discord.js');
const { NO_REASON, buildSanctionEmbed, tryDm } = require('../../services/moderation');
const { createLogger } = require('../../logger');

const log = createLogger('kick');

// /kick @user raison — Expulse un utilisateur du serveur
module.exports = {
  access: { mod: PermissionFlagsBits.KickMembers },
  data: new SlashCommandBuilder()
    .setName('kick')
    .setDescription('Expulse un utilisateur du serveur')
    .addUserOption((option) =>
      option.setName('utilisateur').setDescription("L'utilisateur à expulser").setRequired(true),
    )
    .addStringOption((option) =>
      option.setName('raison').setDescription("La raison de l'expulsion").setRequired(false),
    ),

  async execute(interaction) {
    const targetUser = interaction.options.getUser('utilisateur');
    const reason = interaction.options.getString('raison') || NO_REASON;

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      const member = await interaction.guild.members.fetch(targetUser.id);

      if (!member.kickable) {
        return interaction.editReply({
          content: `❌ Je n'ai pas les permissions nécessaires pour expulser **${targetUser.tag}**. Son rôle est peut-être supérieur au mien.`,
        });
      }

      // DM avant l'expulsion (après, l'utilisateur n'est plus joignable via le serveur)
      await tryDm(
        targetUser,
        buildSanctionEmbed({
          color: '#FFA500',
          title: '👢 Expulsion',
          description: `Vous avez été expulsé du serveur **${interaction.guild.name}**.`,
          reason,
        }),
        'kick',
      );

      await member.kick(`Expulsé par ${interaction.user.tag} - Raison: ${reason}`);

      await interaction.editReply({
        content: `✅ **${targetUser.tag}** a été expulsé avec succès.\nRaison: ${reason}`,
      });
    } catch (error) {
      log.error('Erreur :', error);
      await interaction.editReply({
        content: `❌ Erreur lors de l'expulsion de ${targetUser.tag}. Il n'est peut-être pas sur le serveur.`,
      });
    }
  },
};
