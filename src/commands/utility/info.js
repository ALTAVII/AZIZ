const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const { createLogger } = require('../../logger');

const log = createLogger('info');

/** Formate un timestamp en date Discord complète + relative. */
const discordDate = (timestampMs) => {
  const seconds = Math.floor(timestampMs / 1000);
  return `<t:${seconds}:D> (<t:${seconds}:R>)`;
};

// /info @user — Affiche les informations d'un utilisateur
module.exports = {
  data: new SlashCommandBuilder()
    .setName('info')
    .setDescription("Affiche les informations d'un utilisateur")
    .addUserOption((option) =>
      option.setName('utilisateur').setDescription("L'utilisateur dont afficher les informations").setRequired(true),
    ),

  async execute(interaction) {
    const targetUser = interaction.options.getUser('utilisateur');

    if (!targetUser) {
      return interaction.reply({ content: '❌ Utilisateur introuvable.', flags: MessageFlags.Ephemeral });
    }

    await interaction.deferReply();

    let targetMember = null;
    if (interaction.guild) {
      try {
        targetMember = await interaction.guild.members.fetch(targetUser.id);
      } catch (err) {
        // L'utilisateur n'est pas (ou plus) sur le serveur : on affiche seulement son compte
        log.debug(`${targetUser.tag} introuvable sur le serveur : ${err.message}`);
      }
    }

    const embed = new EmbedBuilder()
      .setTitle(`Informations de ${targetUser.username}`)
      .setThumbnail(targetUser.displayAvatarURL({ dynamic: true, size: 512 }))
      .setColor(0x5865f2)
      .addFields(
        { name: '👤 Nom', value: targetUser.username, inline: true },
        { name: '🆔 ID', value: targetUser.id, inline: true },
        { name: '📅 Compte créé le', value: discordDate(targetUser.createdTimestamp), inline: false },
      );

    if (targetMember) {
      const roles = targetMember.roles.cache
        .filter((r) => r.id !== interaction.guild.id)
        .map((r) => r.toString())
        .join(', ');

      embed.addFields(
        { name: '📥 A rejoint le serveur le', value: discordDate(targetMember.joinedTimestamp), inline: false },
        { name: '🎭 Rôles', value: roles || 'Aucun', inline: false },
      );
    }

    await interaction.editReply({ embeds: [embed] });
  },
};
