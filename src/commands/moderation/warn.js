const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { buildSanctionEmbed } = require('../../services/moderation');
const { createLogger } = require('../../logger');

const log = createLogger('warn');

// /warn @user raison — Avertit un utilisateur en DM
module.exports = {
  access: 'admin',
  data: new SlashCommandBuilder()
    .setName('warn')
    .setDescription('Avertir un utilisateur par DM')
    .addUserOption((option) =>
      option.setName('utilisateur').setDescription("L'utilisateur à avertir").setRequired(true),
    )
    .addStringOption((option) =>
      option.setName('raison').setDescription("La raison de l'avertissement").setRequired(true),
    ),

  async execute(interaction) {
    const targetUser = interaction.options.getUser('utilisateur');
    const reason = interaction.options.getString('raison');

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      const embed = buildSanctionEmbed({
        color: '#FFA500',
        title: '⚠️ Avertissement',
        description: `Vous avez reçu un avertissement sur le serveur **${interaction.guild.name}**.`,
        reason,
      });

      await targetUser.send({ embeds: [embed] });
      await interaction.editReply({
        content: `✅ L'utilisateur ${targetUser.tag} a été averti en DM pour : **${reason}**`,
      });
    } catch (error) {
      log.error("Erreur lors de l'envoi du DM :", error);
      await interaction.editReply({
        content: `❌ Impossible d'envoyer un DM à ${targetUser.tag}. Il a peut-être bloqué les messages privés.`,
      });
    }
  },
};
