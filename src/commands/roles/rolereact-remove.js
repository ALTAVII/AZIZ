const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const {
  loadRoleReactions,
  updateRoleReactions,
  buildRoleReactEmbed,
  resolveTargetMessage,
  removeMessageRoleReaction,
} = require('../../services/roleReactions');

// /rolereact-remove — Retire un rôle-réaction du panneau ou d'un message existant
module.exports = {
  access: 'admin',
  data: new SlashCommandBuilder()
    .setName('rolereact-remove')
    .setDescription('Retire un rôle-réaction du panneau ou d’un message existant')
    .addStringOption((option) => option.setName('emoji').setDescription("L'emoji à retirer").setRequired(true))
    .addStringOption((option) =>
      option
        .setName('message')
        .setDescription('ID ou lien Discord du message (si omis, retire du panneau principal)')
        .setRequired(false),
    )
    .addChannelOption((option) =>
      option.setName('salon').setDescription('Le salon du message (si ID fourni sans lien)').setRequired(false),
    ),

  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const emoji = interaction.options.getString('emoji');
    const messageInput = interaction.options.getString('message');
    const salonOption = interaction.options.getChannel('salon');

    // Cas 1 : Message existant ciblé
    if (messageInput) {
      let targetMessage;
      try {
        targetMessage = await resolveTargetMessage(interaction, messageInput, salonOption);
      } catch (err) {
        return interaction.editReply({ content: `❌ ${err.message}` });
      }

      const { removed, removedKey } = await removeMessageRoleReaction(interaction.guildId, targetMessage.id, emoji);
      if (!removed) {
        return interaction.editReply({ content: `❌ Aucun rôle-réaction n'est associé à ${emoji} sur ce message.` });
      }

      try {
        const keyToRemove = removedKey || emoji;
        const reaction = targetMessage.reactions.cache.get(keyToRemove) || targetMessage.reactions.resolve(keyToRemove);
        if (reaction) {
          await reaction.users.remove(interaction.client.user.id).catch(() => reaction.remove());
        }
      } catch {
        // Ignorer si la suppression de la réaction échoue (permissions, etc.)
      }

      return interaction.editReply({
        content: `✅ Rôle-réaction ${emoji} retiré du message ([voir le message](${targetMessage.url})).`,
      });
    }

    // Cas 2 : Panneau principal
    const currentConfig = await loadRoleReactions(interaction.guildId);
    if (!currentConfig.roles[emoji]) {
      return interaction.editReply({ content: `❌ Aucun jeu n'est associé à ${emoji}.` });
    }

    const config = await updateRoleReactions((current) => {
      delete current.roles[emoji];
    }, interaction.guildId);

    try {
      const channel = await interaction.client.channels.fetch(config.channelId);
      const message = await channel.messages.fetch(config.messageId);
      if (message.author.id === interaction.client.user.id) {
        await message.edit({ embeds: [buildRoleReactEmbed(config)] });
      }
      const reaction = message.reactions.cache.get(emoji);
      if (reaction) await reaction.remove();
    } catch (err) {
      return interaction.editReply({ content: `❌ Impossible de mettre à jour le panneau : ${err.message}` });
    }

    await interaction.editReply({ content: `✅ ${emoji} retiré du panneau.` });
  },
};
