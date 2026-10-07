const { SlashCommandBuilder } = require('discord.js');
const { applyTemporaryVoiceRestriction } = require('../../services/voiceRestriction');

// /son @user — Rend sourd (server deafen) un utilisateur pendant 60s
module.exports = {
  access: 'admin',
  data: new SlashCommandBuilder()
    .setName('son')
    .setDescription('Met en sourdine un utilisateur pendant 1 minute')
    .addUserOption((option) =>
      option.setName('utilisateur').setDescription("L'utilisateur à notifier").setRequired(true),
    ),

  execute: (interaction) =>
    applyTemporaryVoiceRestriction(interaction, {
      name: 'son',
      property: 'deaf',
      failText: 'rendre sourd',
      successText: (tag) => `🔈 **${tag}** est rendu sourd sur le serveur pendant 1 minute.`,
      startLog: 'deafen vocal 60s',
      endLog: 'undeafen automatique après 60s',
    }),
};
