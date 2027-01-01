const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const playing = require('../../services/playing');
const { refreshStatus } = require('../../services/status');

// /stop — Réinitialise le statut du bot. Commande globale (accessible aussi en DM)
module.exports = {
  global: true,
  data: new SlashCommandBuilder().setName('stop').setDescription('Réinitialiser le statut du bot (personne ne joue)'),

  async execute(interaction) {
    const current = playing.get();
    if (current && current.userId !== interaction.user.id) {
      return interaction.reply({
        content: `❌ Seul **${current.username}** (qui est actuellement en jeu) peut utiliser cette commande pour arrêter son activité.`,
        flags: MessageFlags.Ephemeral,
      });
    }

    playing.clear();
    refreshStatus(interaction.client);
    await interaction.reply({ content: "✅ L'activité a été réinitialisée.", flags: MessageFlags.Ephemeral });
  },
};
