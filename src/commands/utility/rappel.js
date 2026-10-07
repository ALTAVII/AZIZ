const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { createLogger } = require('../../logger');

const log = createLogger('rappel');

// /rappel temps raison — Ping l'auteur dans ce salon une fois le délai écoulé
module.exports = {
  data: new SlashCommandBuilder()
    .setName('rappel')
    .setDescription('Te rappelle quelque chose dans ce salon après un délai')
    .addIntegerOption((option) =>
      option.setName('temps').setDescription('Temps en minutes avant le rappel').setRequired(true).setMinValue(1),
    )
    .addStringOption((option) => option.setName('raison').setDescription('La raison du rappel').setRequired(true)),

  async execute(interaction) {
    const minutes = interaction.options.getInteger('temps');
    const raison = interaction.options.getString('raison');
    const channel = interaction.channel;

    await interaction.reply({
      content: `⏰ Rappel programmé dans **${minutes} minute${minutes > 1 ? 's' : ''}** : "${raison}"`,
      flags: MessageFlags.Ephemeral,
    });

    setTimeout(
      async () => {
        try {
          await channel.send({ content: `⏰ <@${interaction.user.id}> Rappel : ${raison}` });
        } catch (err) {
          log.error("Erreur lors de l'envoi du rappel :", err);
        }
      },
      minutes * 60 * 1000,
    );
  },
};
