const { SlashCommandBuilder, MessageFlags } = require('discord.js');

// /envoyer salon message — Envoie un message dans un salon défini
module.exports = {
  access: 'admin',
  data: new SlashCommandBuilder()
    .setName('envoyer')
    .setDescription('Envoie un message dans le salon spécifié')
    .addChannelOption((option) =>
      option.setName('salon').setDescription('Le salon où envoyer le message').setRequired(true),
    )
    .addStringOption((option) => option.setName('message').setDescription('Le message à envoyer').setRequired(true)),

  async execute(interaction) {
    const salon = interaction.options.getChannel('salon');
    const message = interaction.options.getString('message').replace(/\\n/g, '\n');

    try {
      await salon.send({ content: message });
      await interaction.reply({
        content: `✅ Message envoyé avec succès dans <#${salon.id}> !`,
        flags: MessageFlags.Ephemeral,
      });
    } catch (err) {
      await interaction.reply({
        content: `❌ Impossible d'envoyer le message dans ce salon : ${err.message}`,
        flags: MessageFlags.Ephemeral,
      });
    }
  },
};
