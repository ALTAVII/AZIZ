const {
  SlashCommandBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  ChannelSelectMenuBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  EmbedBuilder,
  ChannelType,
  MessageFlags,
  PermissionFlagsBits,
} = require('discord.js');
const {
  AIRPORT_TYPES,
  DISCORD_LIMITS,
  PRESET_COLORS,
  normalizeHexColor,
  hexToInt,
  loadAirportConfig,
  updateAirportConfig,
  truncate,
} = require('../../services/airportConfig');
const { buildAirportMessagePayload } = require('../../services/airport');
const { createLogger } = require('../../logger');

const log = createLogger('aeroport');

const PANEL_TIMEOUT_MS = 5 * 60 * 1000;
const MODAL_TIMEOUT_MS = 2 * 60 * 1000;
const MODAL_DESCRIPTION_MAX = 4000; // Limite API Discord pour TextInput

const TYPE_META = {
  arrivee: {
    label: 'Arrivée',
    emoji: '🛬',
    variables: '`{user}`, `{server}`, `{memberCount}`',
  },
  depart: {
    label: 'Départ',
    emoji: '🛫',
    variables: '`{user}`, `{server}`, `{memberCount}`, `{joined}`',
  },
};

function formatBlockSummary(block) {
  const status = block.actif
    ? '✅ Activé'
    : block.pendingChannelName
      ? `⏳ En attente de **#${block.pendingChannelName}**`
      : '⭕ Désactivé';
  const channel = block.channelId ? `<#${block.channelId}>` : 'Non défini';
  return `${status} • ${channel}`;
}

function buildPanelPayload({ draft, dirty, selectedType, userId, guild }) {
  const block = draft[selectedType];
  const meta = TYPE_META[selectedType];
  const otherType = selectedType === 'arrivee' ? 'depart' : 'arrivee';
  const hasUnsaved = dirty.arrivee || dirty.depart;

  const statusText = block.actif
    ? '✅ Activé'
    : block.pendingChannelName
      ? `⏳ En attente de recréation (#${block.pendingChannelName})`
      : '⭕ Désactivé';

  const embed = new EmbedBuilder()
    .setColor(hexToInt(block.couleur) ?? 0x5865f2)
    .setTitle(`✈️ Configuration Aéroport — ${meta.emoji} ${meta.label}`)
    .setDescription(
      `Configure les messages envoyés lors des arrivées et départs sur **${guild.name}**.\n` +
        `Variables disponibles : ${meta.variables}`,
    )
    .addFields(
      { name: 'Statut', value: statusText, inline: true },
      { name: 'Salon', value: block.channelId ? `<#${block.channelId}>` : 'Non défini', inline: true },
      { name: 'Couleur', value: `\`${block.couleur}\``, inline: true },
      { name: 'Titre', value: block.titre.trim() ? truncate(block.titre, 256) : '*(aucun)*' },
      { name: 'Description', value: block.description.trim() ? truncate(block.description, 1024) : '*(aucune)*' },
      { name: 'Pied de page', value: block.piedDePage.trim() ? truncate(block.piedDePage, 256) : '*(aucun)*' },
      {
        name: `Autre bloc (${TYPE_META[otherType].emoji} ${TYPE_META[otherType].label})`,
        value: formatBlockSummary(draft[otherType]),
      },
    )
    .setFooter({
      text: hasUnsaved
        ? '⚠️ Modifications en brouillon — clique sur Aperçu pour tester, puis Valider pour enregistrer'
        : 'Aucune modification en attente • Aperçu disponible avant validation',
    });

  const typeRow = new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder().setCustomId(`aeroport-type-${userId}`).addOptions(
      {
        label: 'Arrivée',
        value: 'arrivee',
        emoji: '🛬',
        description: 'Message envoyé quand un membre rejoint le serveur',
        default: selectedType === 'arrivee',
      },
      {
        label: 'Départ',
        value: 'depart',
        emoji: '🛫',
        description: 'Message envoyé quand un membre quitte le serveur',
        default: selectedType === 'depart',
      },
    ),
  );

  const channelMenu = new ChannelSelectMenuBuilder()
    .setCustomId(`aeroport-channel-${userId}`)
    .setChannelTypes(ChannelType.GuildText)
    .setPlaceholder("Choisir le salon d'envoi...");
  if (block.channelId && guild.channels.cache.has(block.channelId)) {
    channelMenu.setDefaultChannels(block.channelId);
  }
  const channelRow = new ActionRowBuilder().addComponents(channelMenu);

  const colorOptions = PRESET_COLORS.map((preset) => ({
    label: preset.label,
    value: preset.value,
    emoji: preset.emoji,
    description: preset.value,
    default: block.couleur.toUpperCase() === preset.value.toUpperCase(),
  }));
  colorOptions.push({
    label: 'Personnalisée (hex)',
    value: 'custom',
    emoji: '🎨',
    description: 'Saisir un code hexadécimal (#RRGGBB)',
    default: false,
  });

  const colorRow = new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`aeroport-color-${userId}`)
      .setPlaceholder(`Couleur actuelle : ${block.couleur}`)
      .addOptions(colorOptions),
  );

  const actionsRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`aeroport-texts-${userId}`)
      .setLabel('Textes')
      .setEmoji('✏️')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`aeroport-toggle-${userId}`)
      .setLabel(block.actif ? 'Actif' : 'Inactif')
      .setEmoji(block.actif ? '✅' : '⭕')
      .setStyle(block.actif ? ButtonStyle.Success : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`aeroport-preview-${userId}`)
      .setLabel('Aperçu')
      .setEmoji('👁️')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`aeroport-save-${userId}`)
      .setLabel('Valider')
      .setEmoji('💾')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`aeroport-cancel-${userId}`)
      .setLabel('Annuler')
      .setEmoji('❌')
      .setStyle(ButtonStyle.Danger),
  );

  return { embeds: [embed], components: [typeRow, channelRow, colorRow, actionsRow] };
}

function buildHexColorModal(modalId, currentColor) {
  return new ModalBuilder()
    .setCustomId(modalId)
    .setTitle('Couleur personnalisée (hexadécimale)')
    .addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('hex')
          .setLabel('Code couleur (#RRGGBB ou RRGGBB)')
          .setStyle(TextInputStyle.Short)
          .setPlaceholder('#D9714E')
          .setValue(currentColor || '#D9714E')
          .setMinLength(6)
          .setMaxLength(7)
          .setRequired(true),
      ),
    );
}

function buildTextsModal(modalId, block, typeLabel) {
  return new ModalBuilder()
    .setCustomId(modalId)
    .setTitle(`Textes — ${typeLabel}`)
    .addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('titre')
          .setLabel(`Titre (max ${DISCORD_LIMITS.title} car.)`)
          .setStyle(TextInputStyle.Short)
          .setMaxLength(DISCORD_LIMITS.title)
          .setRequired(false)
          .setValue(block.titre.slice(0, DISCORD_LIMITS.title)),
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('description')
          .setLabel(`Description (max ${DISCORD_LIMITS.description} car.)`)
          .setStyle(TextInputStyle.Paragraph)
          .setMaxLength(MODAL_DESCRIPTION_MAX)
          .setRequired(false)
          .setValue(block.description.slice(0, MODAL_DESCRIPTION_MAX)),
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('piedDePage')
          .setLabel(`Pied de page (max ${DISCORD_LIMITS.footer} car.)`)
          .setStyle(TextInputStyle.Short)
          .setMaxLength(DISCORD_LIMITS.footer)
          .setRequired(false)
          .setValue(block.piedDePage.slice(0, DISCORD_LIMITS.footer)),
      ),
    );
}

async function updatePanelAfterModal(submitted, rootInteraction, payload) {
  if (submitted.isFromMessage()) {
    await submitted.update(payload);
  } else {
    await submitted.deferUpdate();
    await rootInteraction.editReply(payload);
  }
}

// /aéroport — Panneau interactif pour configurer les messages d'arrivée et de départ
module.exports = {
  access: { mod: PermissionFlagsBits.ManageGuild },
  data: new SlashCommandBuilder()
    .setName('aéroport')
    .setDescription("Configure les messages d'arrivée et d'au revoir (embed + bannière)"),

  async execute(interaction) {
    const userId = interaction.user.id;
    // La base est en ligne : on répond à Discord avant de l'interroger (il n'attend que 3 secondes)
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const saved = await loadAirportConfig(interaction.guildId);
    const draft = {
      arrivee: { ...saved.arrivee },
      depart: { ...saved.depart },
    };
    const dirty = { arrivee: false, depart: false };
    let selectedType = 'arrivee';

    const render = () => buildPanelPayload({ draft, dirty, selectedType, userId, guild: interaction.guild });

    const message = await interaction.editReply(render());

    const collector = message.createMessageComponentCollector({
      filter: (i) => i.user.id === userId,
      time: PANEL_TIMEOUT_MS,
    });

    collector.on('collect', async (i) => {
      try {
        if (i.customId === `aeroport-type-${userId}`) {
          selectedType = i.values[0] === 'depart' ? 'depart' : 'arrivee';
          await i.update(render());
          return;
        }

        if (i.customId === `aeroport-channel-${userId}`) {
          draft[selectedType].channelId = i.values[0] ?? null;
          draft[selectedType].pendingChannelName = null;
          dirty[selectedType] = true;
          await i.update(render());
          return;
        }

        if (i.customId === `aeroport-color-${userId}`) {
          const choice = i.values[0];
          if (choice === 'custom') {
            const modalId = `aeroport-hexmodal-${userId}-${Date.now()}`;
            await i.showModal(buildHexColorModal(modalId, draft[selectedType].couleur));

            const submitted = await i
              .awaitModalSubmit({
                filter: (m) => m.customId === modalId && m.user.id === userId,
                time: MODAL_TIMEOUT_MS,
              })
              .catch(() => null);
            if (!submitted) return;

            const normalized = normalizeHexColor(submitted.fields.getTextInputValue('hex'));
            if (!normalized) {
              await submitted.reply({
                content:
                  '❌ Couleur hexadécimale invalide. Utilise exactement 6 caractères hexadécimaux (ex. `#D9714E` ou `D9714E`).',
                flags: MessageFlags.Ephemeral,
              });
              return;
            }

            draft[selectedType].couleur = normalized;
            dirty[selectedType] = true;
            await updatePanelAfterModal(submitted, interaction, render());
            return;
          }

          const normalized = normalizeHexColor(choice);
          if (normalized) {
            draft[selectedType].couleur = normalized;
            dirty[selectedType] = true;
          }
          await i.update(render());
          return;
        }

        if (i.customId === `aeroport-texts-${userId}`) {
          const modalId = `aeroport-textsmodal-${userId}-${Date.now()}`;
          await i.showModal(buildTextsModal(modalId, draft[selectedType], TYPE_META[selectedType].label));

          const submitted = await i
            .awaitModalSubmit({
              filter: (m) => m.customId === modalId && m.user.id === userId,
              time: MODAL_TIMEOUT_MS,
            })
            .catch(() => null);
          if (!submitted) return;

          const titre = submitted.fields.getTextInputValue('titre');
          const description = submitted.fields.getTextInputValue('description');
          const piedDePage = submitted.fields.getTextInputValue('piedDePage');

          if (titre.length > DISCORD_LIMITS.title) {
            await submitted.reply({
              content: `❌ Le titre dépasse la limite Discord de ${DISCORD_LIMITS.title} caractères.`,
              flags: MessageFlags.Ephemeral,
            });
            return;
          }
          if (description.length > DISCORD_LIMITS.description) {
            await submitted.reply({
              content: `❌ La description dépasse la limite Discord de ${DISCORD_LIMITS.description} caractères.`,
              flags: MessageFlags.Ephemeral,
            });
            return;
          }
          if (piedDePage.length > DISCORD_LIMITS.footer) {
            await submitted.reply({
              content: `❌ Le pied de page dépasse la limite Discord de ${DISCORD_LIMITS.footer} caractères.`,
              flags: MessageFlags.Ephemeral,
            });
            return;
          }
          if (!titre.trim() && !description.trim()) {
            await submitted.reply({
              content: '❌ Le titre et la description ne peuvent pas être tous les deux vides.',
              flags: MessageFlags.Ephemeral,
            });
            return;
          }

          draft[selectedType].titre = titre;
          draft[selectedType].description = description;
          draft[selectedType].piedDePage = piedDePage;
          dirty[selectedType] = true;
          await updatePanelAfterModal(submitted, interaction, render());
          return;
        }

        if (i.customId === `aeroport-toggle-${userId}`) {
          draft[selectedType].actif = !draft[selectedType].actif;
          dirty[selectedType] = true;
          await i.update(render());
          return;
        }

        if (i.customId === `aeroport-preview-${userId}`) {
          await i.deferReply({ flags: MessageFlags.Ephemeral });
          const payload = await buildAirportMessagePayload({
            block: draft[selectedType],
            type: selectedType,
            userId: i.user.id,
            userDisplayName: i.member?.displayName || i.user.globalName || i.user.username,
            avatarUrl: i.user.displayAvatarURL({ extension: 'png', size: 256 }),
            guild: i.guild,
            joinedTimestamp: i.member?.joinedTimestamp ?? null,
          });
          await i.editReply({
            content: `👁️ **Aperçu — ${TYPE_META[selectedType].emoji} ${TYPE_META[selectedType].label}** (non encore enregistré si modifié) :`,
            ...payload,
          });
          return;
        }

        if (i.customId === `aeroport-save-${userId}`) {
          for (const type of AIRPORT_TYPES) {
            if (draft[type].actif && !draft[type].channelId) {
              await i.reply({
                content: `❌ Sélectionne un salon textuel pour **${TYPE_META[type].label}** avant de l'activer.`,
                flags: MessageFlags.Ephemeral,
              });
              return;
            }
          }

          await i.deferUpdate();
          const finalConfig = await updateAirportConfig((config) => {
            for (const type of AIRPORT_TYPES) {
              config[type] = {
                ...draft[type],
                configuredBy: dirty[type] || !config[type].configuredBy ? userId : config[type].configuredBy,
                pendingChannelName: draft[type].channelId ? null : draft[type].pendingChannelName,
              };
            }
          }, interaction.guildId);

          collector.stop('saved');
          await i.editReply({
            content:
              `✅ **Configuration Aéroport enregistrée !**\n` +
              `• 🛬 **Arrivée** : ${formatBlockSummary(finalConfig.arrivee)}\n` +
              `• 🛫 **Départ** : ${formatBlockSummary(finalConfig.depart)}`,
            embeds: [],
            components: [],
          });
          return;
        }

        if (i.customId === `aeroport-cancel-${userId}`) {
          collector.stop('cancelled');
          await i.update({
            content: '❌ Configuration annulée. Aucune modification enregistrée.',
            embeds: [],
            components: [],
          });
        }
      } catch (err) {
        log.error('Erreur dans le panneau /aéroport :', err);
        const errorPayload = {
          content: '❌ Une erreur est survenue lors du traitement.',
          flags: MessageFlags.Ephemeral,
        };
        if (i.deferred || i.replied) {
          await i.followUp(errorPayload).catch(() => {});
        } else {
          await i.reply(errorPayload).catch(() => {});
        }
      }
    });

    collector.on('end', (_collected, reason) => {
      if (reason === 'time') {
        interaction
          .editReply({
            content: '⏳ Panneau `/aéroport` expiré après 5 minutes d’inactivité. Relance `/aéroport` pour continuer.',
            components: [],
          })
          .catch(() => {});
      }
    });
  },
};
