const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const {
  loadRoleReactions,
  updateRoleReactions,
  buildRoleReactEmbed,
  resolveTargetMessage,
} = require('../../services/roleReactions');
const { createLogger } = require('../../logger');

const log = createLogger('rolereact');

// /rolereact-setup — Crée le panneau de rôles-réactions ou associe un message existant
module.exports = {
  access: 'admin',
  data: new SlashCommandBuilder()
    .setName('rolereact-setup')
    .setDescription('Configure le panneau de rôles (nouveau ou sur un message existant)')
    .addStringOption((option) =>
      option
        .setName('message')
        .setDescription("ID ou lien Discord d'un message existant à utiliser comme panneau (optionnel)")
        .setRequired(false),
    )
    .addChannelOption((option) =>
      option.setName('salon').setDescription('Le salon du message (si ID fourni sans lien)').setRequired(false),
    ),

  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const messageInput = interaction.options.getString('message');
    const salonOption = interaction.options.getChannel('salon');
    const config = await loadRoleReactions(interaction.guildId);

    let message;
    let isExisting = false;

    if (messageInput) {
      try {
        message = await resolveTargetMessage(interaction, messageInput, salonOption);
        isExisting = true;
      } catch (err) {
        return interaction.editReply({ content: `❌ ${err.message}` });
      }
    } else {
      message = await interaction.channel.send({ embeds: [buildRoleReactEmbed(config)] });
    }

    // Réagir avec les emojis déjà configurés
    for (const emoji of Object.keys(config.roles)) {
      try {
        await message.react(emoji);
      } catch (err) {
        log.warn(`Emoji ignoré (${emoji}) : ${err.message}`);
      }
    }

    await updateRoleReactions((current) => {
      current.channelId = message.channel.id;
      current.messageId = message.id;
    }, interaction.guildId);

    if (isExisting) {
      await interaction.editReply({
        content: `✅ Message existant configuré comme panneau de rôles-réactions ([voir le message](${message.url})).`,
      });
    } else {
      await interaction.editReply({ content: '✅ Panneau de rôles-réactions créé dans ce salon.' });
    }
  },
};
