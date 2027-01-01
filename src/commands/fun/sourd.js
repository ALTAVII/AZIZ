const { SlashCommandBuilder } = require('discord.js');
const { applyTemporaryVoiceRestriction } = require('../../services/voiceRestriction');

// /sourd @user — Rend sourd (server deafen) un utilisateur pendant 60s
module.exports = {
  access: 'admin',
  data: new SlashCommandBuilder()
    .setName('sourd')
    .setDescription('Met en sourdine un utilisateur pendant 1 minute')
    .addUserOption((option) =>
      option.setName('utilisateur').setDescription("L'utilisateur à notifier").setRequired(true),
    ),

  execute: (interaction) =>
    applyTemporaryVoiceRestriction(interaction, {
      name: 'sourd',
      property: 'deaf',
      failText: 'rendre sourd',
      successText: (tag) => `🔈 **${tag}** est rendu sourd sur le serveur pendant 1 minute.`,
      startLog: 'deafen vocal 60s',
      endLog: 'undeafen automatique après 60s',
    }),
};
