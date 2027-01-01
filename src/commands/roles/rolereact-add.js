const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const {
  loadRoleReactions,
  updateRoleReactions,
  buildRoleReactEmbed,
  resolveTargetMessage,
  addMessageRoleReaction,
} = require('../../services/roleReactions');

// /rolereact-add — Ajoute un rôle-réaction au panneau ou à un message existant
module.exports = {
  access: 'admin',
  data: new SlashCommandBuilder()
    .setName('rolereact-add')
    .setDescription('Ajoute un rôle-réaction au panneau ou à un message existant')
    .addStringOption((option) =>
      option.setName('emoji').setDescription("L'emoji à associer (ex: 🎮, ✅)").setRequired(true),
    )
    .addRoleOption((option) => option.setName('role').setDescription('Le rôle à attribuer').setRequired(true))
    .addStringOption((option) =>
      option
        .setName('message')
        .setDescription("ID ou lien Discord d'un message existant (si omis, utilise le panneau)")
        .setRequired(false),
    )
    .addChannelOption((option) =>
      option.setName('salon').setDescription('Le salon du message (si ID fourni sans lien)').setRequired(false),
    )
    .addStringOption((option) =>
      option.setName('label').setDescription('Nom affiché (ex: GTA V — par défaut: nom du rôle)').setRequired(false),
    ),

  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const emoji = interaction.options.getString('emoji');
    const role = interaction.options.getRole('role');
    const messageInput = interaction.options.getString('message');
    const salonOption = interaction.options.getChannel('salon');
    const label = interaction.options.getString('label') || role.name;

    // Vérification des permissions sur le rôle
    if (role.managed) {
      return interaction.editReply({
        content: '❌ Ce rôle est géré automatiquement par une intégration et ne peut pas être attribué.',
      });
    }
    const me = interaction.guild?.members?.me;
    if (me && role.comparePositionTo(me.roles.highest) >= 0) {
      return interaction.editReply({
        content: '❌ Je ne peux pas attribuer ce rôle car il est supérieur ou égal à mon rôle le plus élevé.',
      });
    }

    // Cas 1 : Message existant ciblé
    if (messageInput) {
      let targetMessage;
      try {
        targetMessage = await resolveTargetMessage(interaction, messageInput, salonOption);
      } catch (err) {
        return interaction.editReply({ content: `❌ ${err.message}` });
      }

      try {
        await targetMessage.react(emoji);
      } catch (err) {
        return interaction.editReply({
          content: `❌ Impossible d'ajouter la réaction ${emoji} sur ce message : ${err.message}`,
        });
      }

      await addMessageRoleReaction(interaction.guildId, {
        channelId: targetMessage.channel.id,
        messageId: targetMessage.id,
        emoji,
        roleId: role.id,
        label,
      });

      return interaction.editReply({
        content: `✅ Rôle-réaction ajouté sur le message existant ([voir le message](${targetMessage.url})) :\n${emoji} attribuera le rôle <@&${role.id}> (**${label}**).`,
      });
    }

    // Cas 2 : Panneau principal
    const currentConfig = await loadRoleReactions(interaction.guildId);
    if (!currentConfig.messageId) {
      return interaction.editReply({
        content:
          "❌ Aucun panneau n'existe encore. Utilise `/rolereact-setup` d'abord, ou renseigne l'option `message` pour cibler un message existant.",
      });
    }

    const config = await updateRoleReactions((current) => {
      current.roles[emoji] = { roleId: role.id, label };
    }, interaction.guildId);

    try {
      const channel = await interaction.client.channels.fetch(config.channelId);
      const message = await channel.messages.fetch(config.messageId);
      if (message.author.id === interaction.client.user.id) {
        await message.edit({ embeds: [buildRoleReactEmbed(config)] });
      }
      await message.react(emoji);
    } catch (err) {
      return interaction.editReply({ content: `❌ Impossible de mettre à jour le panneau : ${err.message}` });
    }

    await interaction.editReply({ content: `✅ **${label}** (${emoji}) ajouté — associé au rôle <@&${role.id}>.` });
  },
};
