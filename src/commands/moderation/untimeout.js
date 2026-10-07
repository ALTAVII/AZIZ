const { SlashCommandBuilder, MessageFlags, PermissionFlagsBits } = require('discord.js');
const { buildSanctionEmbed, tryDm } = require('../../services/moderation');
const { createLogger } = require('../../logger');

const log = createLogger('untimeout');

// /untimeout @user — Retire le timeout d'un utilisateur
module.exports = {
  access: { mod: PermissionFlagsBits.ModerateMembers },
  data: new SlashCommandBuilder()
    .setName('untimeout')
    .setDescription("Retire le timeout d'un utilisateur")
    .addUserOption((option) =>
      option.setName('utilisateur').setDescription("L'utilisateur concerné").setRequired(true),
    ),

  async execute(interaction) {
    const targetUser = interaction.options.getUser('utilisateur');

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      const member = await interaction.guild.members.fetch(targetUser.id);

      if (!member.moderatable) {
        return interaction.editReply({
          content: `❌ Je n'ai pas les permissions nécessaires pour gérer **${targetUser.tag}**.`,
        });
      }

      if (!member.isCommunicationDisabled()) {
        return interaction.editReply({ content: `ℹ️ **${targetUser.tag}** n'est pas actuellement en timeout.` });
      }

      await member.timeout(null, `Timeout retiré par ${interaction.user.tag}`);

      await tryDm(
        targetUser,
        buildSanctionEmbed({
          color: '#00FF00',
          title: '✅ Fin de Timeout',
          description: `Votre timeout sur le serveur **${interaction.guild.name}** a été retiré.`,
        }),
        'fin de timeout',
      );

      await interaction.editReply({ content: `✅ Le timeout de **${targetUser.tag}** a été retiré avec succès.` });
    } catch (error) {
      log.error('Erreur :', error);
      await interaction.editReply({ content: `❌ Erreur lors du retrait du timeout pour ${targetUser.tag}.` });
    }
  },
};
