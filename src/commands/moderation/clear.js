const {
  SlashCommandBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  MessageFlags,
} = require('discord.js');
const { createLogger } = require('../../logger');
const { migrateAirportChannel } = require('../../services/airportConfig');

const log = createLogger('clear');

/**
 * Vide entièrement un salon en le clonant (mêmes paramètres, permissions et
 * position) puis en supprimant l'original : le nouveau salon ne contient plus aucun message.
 * @param {import('discord.js').ButtonInteraction} interaction
 */
async function executeClear(interaction) {
  await interaction.update({ content: '⏳ Vidage du salon en cours...', components: [] });

  const oldChannel = interaction.channel;

  try {
    const newChannel = await oldChannel.clone({ reason: `Salon vidé par ${interaction.user.tag} via /clear` });
    await newChannel.setPosition(oldChannel.position);
    // Mettre à jour la config /aéroport avant de supprimer l'ancien salon pour éviter une fausse alerte channelDelete
    await migrateAirportChannel(oldChannel.guildId, oldChannel.id, newChannel.id);
    await oldChannel.delete(`Salon vidé par ${interaction.user.tag} via /clear`);

    await newChannel.send({ content: `🧹 Salon vidé par **${interaction.user.tag}**.` });
    log.info(`Salon #${oldChannel.name} vidé par ${interaction.user.tag}`);
  } catch (err) {
    log.error('Erreur lors du vidage du salon :', err);
  }
}

/**
 * Boutons "clear-confirm-<userId>" / "clear-cancel-<userId>".
 * @param {import('discord.js').ButtonInteraction} interaction
 * @param {string} type confirm | cancel
 */
async function handleClearButton(interaction, type) {
  if (type === 'confirm') {
    await executeClear(interaction);
  } else if (type === 'cancel') {
    await interaction.update({ content: '❌ Vidage annulé.', components: [] });
  }
}

// /clear — Vide le salon (clone + suppression), après confirmation
module.exports = {
  access: 'admin',
  data: new SlashCommandBuilder()
    .setName('clear')
    .setDescription("Vide entièrement ce salon (clone + suppression de l'original)"),

  buttons: { clear: handleClearButton },

  async execute(interaction) {
    const oldChannel = interaction.channel;
    if (!oldChannel || oldChannel.type !== ChannelType.GuildText) {
      return interaction.reply({
        content: '❌ Cette commande ne fonctionne que dans un salon textuel.',
        flags: MessageFlags.Ephemeral,
      });
    }

    const confirmRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`clear-confirm-${interaction.user.id}`)
        .setLabel('Confirmer')
        .setStyle(ButtonStyle.Danger),
      new ButtonBuilder()
        .setCustomId(`clear-cancel-${interaction.user.id}`)
        .setLabel('Annuler')
        .setStyle(ButtonStyle.Secondary),
    );

    await interaction.reply({
      content: `⚠️ Es-tu sûr de vouloir vider **#${oldChannel.name}** ? Tous les messages seront définitivement perdus.`,
      components: [confirmRow],
      flags: MessageFlags.Ephemeral,
    });
  },
};
