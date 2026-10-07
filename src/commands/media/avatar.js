const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');

// /avatar @user — Affiche la photo de profil de l'utilisateur ciblé
module.exports = {
  data: new SlashCommandBuilder()
    .setName('avatar')
    .setDescription("Affiche la photo de profil d'un utilisateur")
    .addUserOption((option) =>
      option.setName('utilisateur').setDescription("L'utilisateur dont afficher l'avatar").setRequired(true),
    ),

  async execute(interaction) {
    const targetUser = interaction.options.getUser('utilisateur');
    const avatarUrl = targetUser.displayAvatarURL({ size: 1024, extension: 'png', forceStatic: false });

    const embed = new EmbedBuilder()
      .setTitle(`Avatar de ${targetUser.username}`)
      .setImage(avatarUrl)
      .setColor(0x5865f2);

    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  },
};
