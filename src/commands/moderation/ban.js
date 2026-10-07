const { SlashCommandBuilder, MessageFlags, PermissionFlagsBits } = require('discord.js');
const { NO_REASON, buildSanctionEmbed, tryDm } = require('../../services/moderation');
const { createLogger } = require('../../logger');

const log = createLogger('ban');

// /ban @user raison — Bannit un utilisateur du serveur
// Le motif commence par "Banni par " : le dashboard s'en sert pour lister les bans faits via le bot.
module.exports = {
  access: { mod: PermissionFlagsBits.BanMembers },
  data: new SlashCommandBuilder()
    .setName('ban')
    .setDescription('Bannit un utilisateur du serveur')
    .addUserOption((option) => option.setName('utilisateur').setDescription("L'utilisateur à bannir").setRequired(true))
    .addStringOption((option) =>
      option.setName('raison').setDescription('La raison du bannissement').setRequired(false),
    ),

  async execute(interaction) {
    const targetUser = interaction.options.getUser('utilisateur');
    const reason = interaction.options.getString('raison') || NO_REASON;

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      // Vérifier les permissions et prévenir en DM si l'utilisateur est sur le serveur
      let member = null;
      try {
        member = await interaction.guild.members.fetch(targetUser.id);
      } catch {
        log.info(`${targetUser.tag} n'est pas sur le serveur : bannissement par ID uniquement`);
      }

      if (member) {
        if (!member.bannable) {
          return interaction.editReply({
            content: `❌ Je n'ai pas les permissions nécessaires pour bannir **${targetUser.tag}**. Son rôle est peut-être supérieur au mien.`,
          });
        }

        await tryDm(
          targetUser,
          buildSanctionEmbed({
            color: '#FF0000',
            title: '🔨 Bannissement',
            description: `Vous avez été banni du serveur **${interaction.guild.name}**.`,
            reason,
          }),
          'ban',
        );
      }

      await interaction.guild.members.ban(targetUser.id, {
        reason: `Banni par ${interaction.user.tag} - Raison: ${reason}`,
      });

      await interaction.editReply({
        content: `✅ **${targetUser.tag}** a été banni avec succès.\nRaison: ${reason}`,
      });
    } catch (error) {
      log.error('Erreur :', error);
      await interaction.editReply({ content: `❌ Erreur lors du bannissement de ${targetUser.tag}.` });
    }
  },
};
