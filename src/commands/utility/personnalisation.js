const { SlashCommandBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');
const { canUse, denyMessage } = require('../../utils/permissions');
const { downloadBuffer } = require('../../utils/http');
const { createLogger } = require('../../logger');

const log = createLogger('personnalisation');

const WAIT_MS = 30_000;
// Le nom, l'avatar et la bannière sont les mêmes sur tous les serveurs
const ACCESS = 'home-admin';

/**
 * Gère le clic sur l'un des 3 boutons de /personnalisation : attend 30 secondes une
 * réponse de l'admin dans le salon (texte pour le nom, pièce jointe PNG/GIF pour
 * l'avatar/la bannière) puis applique le changement automatiquement.
 * @param {import('discord.js').ButtonInteraction} interaction
 * @param {'nom' | 'avatar' | 'banniere'} type
 */
async function handlePersonnalisationChoice(interaction, type) {
  // Un ancien panneau peut rester ouvert : les droits sont revérifiés au clic
  if (!canUse(interaction, ACCESS)) {
    return interaction.reply({ content: denyMessage(ACCESS), flags: MessageFlags.Ephemeral });
  }

  const promptText =
    type === 'nom'
      ? '✏️ Envoie le **nouveau nom** du bot dans ce salon (tu as 30 secondes).'
      : "🖼️ Envoie l'image (**PNG** ou **GIF**) souhaitée dans ce salon (tu as 30 secondes).";

  await interaction.update({ content: promptText, components: [] });

  const collected = await interaction.channel.awaitMessages({
    filter: (m) => m.author.id === interaction.user.id,
    max: 1,
    time: WAIT_MS,
  });

  const msg = collected.first();
  if (!msg) {
    return interaction.followUp({
      content: '⏳ Temps écoulé, aucune modification appliquée.',
      flags: MessageFlags.Ephemeral,
    });
  }

  // Nettoie le salon (peut échouer si la permission manque)
  msg.delete().catch((err) => log.debug(`Suppression du message impossible : ${err.message}`));

  const botUser = interaction.client.user;

  try {
    if (type === 'nom') {
      const newName = msg.content.trim();
      if (!newName) throw new Error('Le nom envoyé est vide.');

      await botUser.setUsername(newName);
      await interaction.followUp({ content: `✅ Nom du bot changé en **${newName}**.` });
      log.info(`Nom changé en "${newName}" par ${interaction.user.tag}`);
    } else {
      const attachment = msg.attachments.first();
      const validExt = attachment && /\.(png|gif)$/i.test(attachment.name || '');
      const validType = attachment && ['image/png', 'image/gif'].includes(attachment.contentType);

      if (!attachment || (!validExt && !validType)) {
        throw new Error("Aucune image PNG ou GIF valide n'a été reçue.");
      }

      const buffer = await downloadBuffer(attachment.url);

      if (type === 'avatar') {
        await botUser.setAvatar(buffer);
        await interaction.followUp({ content: '✅ Avatar du bot mis à jour.' });
        log.info(`Avatar changé par ${interaction.user.tag}`);
      } else {
        await botUser.setBanner(buffer);
        await interaction.followUp({ content: '✅ Bannière du bot mise à jour.' });
        log.info(`Bannière changée par ${interaction.user.tag}`);
      }
    }
  } catch (err) {
    log.error('Erreur :', err);

    let errorMessage = `❌ Échec de la modification : ${err.message}`;
    if (err.message.includes('USERNAME_TOO_MANY_REQUESTS')) {
      errorMessage = '❌ Discord limite les changements de nom à quelques fois par heure. Réessaie plus tard.';
    } else if (err.code === 50035) {
      errorMessage = '❌ Discord a refusé le fichier (format invalide, ou changement trop fréquent).';
    }

    await interaction.followUp({ content: errorMessage, flags: MessageFlags.Ephemeral });
  }
}

// /personnalisation — Change le nom, l'avatar ou la bannière du bot
module.exports = {
  access: ACCESS,
  data: new SlashCommandBuilder()
    .setName('personnalisation')
    .setDescription("Changer le nom, l'avatar ou la bannière du bot"),

  buttons: { perso: handlePersonnalisationChoice },

  async execute(interaction) {
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`perso-nom-${interaction.user.id}`)
        .setLabel('Nom')
        .setEmoji('📛')
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(`perso-avatar-${interaction.user.id}`)
        .setLabel('Avatar')
        .setEmoji('🖼️')
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(`perso-banniere-${interaction.user.id}`)
        .setLabel('Bannière')
        .setEmoji('🎨')
        .setStyle(ButtonStyle.Primary),
    );

    await interaction.reply({
      content: 'Que veux-tu modifier ?',
      components: [row],
      flags: MessageFlags.Ephemeral,
    });
  },
};
