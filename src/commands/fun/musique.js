const { SlashCommandBuilder } = require('discord.js');
const { applyTemporaryVoiceRestriction } = require('../../services/voiceRestriction');

// /musique @user — Rend muet un utilisateur 1 min
module.exports = {
  access: 'admin',
  data: new SlashCommandBuilder()
    .setName('musique')
    .setDescription('Rend muet un utilisateur pendant 1 minute')
    .addUserOption((option) =>
      option.setName('utilisateur').setDescription("L'utilisateur à rendre muet").setRequired(true),
    ),

  execute: (interaction) =>
    applyTemporaryVoiceRestriction(interaction, {
      name: 'musique',
      property: 'mute',
      failText: 'rendre muet',
      successText: (tag) => `🔇 **${tag}** est rendu muet sur le serveur pendant 1 minute.`,
      startLog: 'mute vocal 60s',
      endLog: 'unmute automatique après 60s',
    }),
};
