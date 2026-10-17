const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { createLogger } = require('../../logger');

const log = createLogger('infoaziz');

// /infoaziz — Affiche toutes les fonctionnalités et commandes du bot
module.exports = {
  data: new SlashCommandBuilder()
    .setName('infoaziz')
    .setDescription('Affiche toutes les fonctionnalités et commandes du bot'),

  async execute(interaction) {
    await interaction.deferReply();

    let description = '**Voici toutes mes fonctionnalités (Commandes Serveur) :**\n\n';

    try {
      const commands = await interaction.client.application.commands.fetch();

      commands.forEach((cmd) => {
        // Les commandes à accès restreint sont signalées d'après leur déclaration `access`
        const restricted = interaction.client.commands.get(cmd.name)?.access;
        description += `**/${cmd.name}** ${restricted ? '*(Admin/Mod)*' : ''} : ${cmd.description}\n`;
      });
    } catch (error) {
      log.error('Erreur lors de la récupération des commandes :', error);
      description += '*(Impossible de charger la liste des commandes dynamiquement)*\n';
    }

    const embed = new EmbedBuilder()
      .setTitle("ℹ️ Informations & Fonctionnalités d'Aziz")
      .setColor(0x5865f2)
      .setDescription(description)
      .setThumbnail(interaction.client.user.displayAvatarURL());

    await interaction.editReply({ embeds: [embed] });
  },
};
