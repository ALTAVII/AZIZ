// ============================================================
// roleReactions.js — Configuration et affichage du panneau et des messages de rôles-réactions
// Dans la base, une ligne par serveur : {
//   channelId,
//   messageId,
//   roles: { emoji: { roleId, label } },
//   messages: {
//     <messageId>: {
//       channelId,
//       roles: { emoji: { roleId, label } }
//     }
//   }
// }
// ============================================================

const { EmbedBuilder } = require('discord.js');
const { GUILD_ID } = require('../config');
const { getDatabase } = require('./database');

const KIND = 'rolereact';

const emptyConfig = () => ({ channelId: null, messageId: null, roles: {}, messages: {} });

/** Complète une configuration lue dans la base. */
function normalizeConfig(loaded) {
  return {
    ...emptyConfig(),
    ...loaded,
    roles: loaded?.roles ? { ...loaded.roles } : {},
    messages: loaded?.messages ? { ...loaded.messages } : {},
  };
}

function requireGuild(guildId) {
  if (!guildId) throw new Error('GUILD_ID est requis pour enregistrer les rôles-réactions.');
}

/** Configuration du panneau et des messages d'un serveur (par défaut : le serveur principal). */
async function loadRoleReactions(guildId = GUILD_ID) {
  if (!guildId) return emptyConfig();
  const database = await getDatabase();
  return normalizeConfig(await database.getGuild(KIND, guildId));
}

async function saveRoleReactions(config, guildId = GUILD_ID) {
  requireGuild(guildId);
  const database = await getDatabase();
  await database.setGuild(KIND, guildId, config);
}

/** Modifie la configuration d'un serveur et la sauvegarde. Retourne la configuration à jour. */
async function updateRoleReactions(mutate, guildId = GUILD_ID) {
  requireGuild(guildId);
  const database = await getDatabase();
  return database.updateGuild(KIND, guildId, (current) => {
    const config = normalizeConfig(current);
    mutate(config);
    return config;
  });
}

/**
 * Extrait les identifiants d'un message Discord à partir d'un lien Discord ou d'un ID brut.
 * @param {string} input
 * @param {string} [fallbackChannelId]
 * @returns {{ guildId?: string, channelId?: string, messageId: string } | null}
 */
function parseMessageReference(input, fallbackChannelId) {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();

  // URL Discord : https://discord.com/channels/<guildId>/<channelId>/<messageId>
  const urlMatch = trimmed.match(
    /^(?:https?:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/channels\/)(\d+|@me)\/(\d+)\/(\d+)/i,
  );
  if (urlMatch) {
    return {
      guildId: urlMatch[1] === '@me' ? undefined : urlMatch[1],
      channelId: urlMatch[2],
      messageId: urlMatch[3],
    };
  }

  // Snowflake ID (chiffres uniquement)
  if (/^\d+$/.test(trimmed)) {
    return {
      channelId: fallbackChannelId,
      messageId: trimmed,
    };
  }

  return null;
}

/**
 * Résout et vérifie un message cible sur Discord (par lien ou par ID + salon).
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {string} input ID ou lien du message
 * @param {import('discord.js').GuildBasedChannel | null} [channelOption] Salon optionnel
 * @returns {Promise<import('discord.js').Message>}
 */
async function resolveTargetMessage(interaction, input, channelOption) {
  const fallbackChannelId = channelOption?.id || interaction.channelId;
  const parsed = parseMessageReference(input, fallbackChannelId);

  if (!parsed) {
    throw new Error("Format de message invalide. Fournis l'identifiant (ID) du message ou son lien Discord.");
  }

  if (parsed.guildId && parsed.guildId !== interaction.guildId) {
    throw new Error("Ce message n'appartient pas à ce serveur.");
  }

  const channelId = channelOption?.id || parsed.channelId;
  if (!channelId) {
    throw new Error("Impossible de déterminer le salon du message. Spécifie l'option salon.");
  }

  const channel = await interaction.client.channels.fetch(channelId).catch(() => null);
  if (!channel || channel.guildId !== interaction.guildId || !channel.isTextBased()) {
    throw new Error("Salon textuel introuvable ou n'appartenant pas à ce serveur.");
  }

  const message = await channel.messages.fetch(parsed.messageId).catch(() => null);
  if (!message) {
    throw new Error(
      "Message introuvable dans ce salon. Vérifie l'ID/lien et que le bot a accès aux anciens messages du salon.",
    );
  }

  return message;
}

/**
 * Recherche une entrée de rôle pour un emoji donné dans une map de rôles.
 * Tolère les variations de sélecteur Unicode (\uFE0F) et les IDs d'emojis personnalisés.
 * @param {Record<string, { roleId: string, label?: string }>} rolesMap
 * @param {string} emojiKey
 * @param {import('discord.js').ReactionEmoji} [reactionEmoji]
 * @returns {{ roleId: string, label?: string } | undefined}
 */
function findRoleEntry(rolesMap, emojiKey, reactionEmoji) {
  if (!rolesMap || typeof rolesMap !== 'object') return undefined;

  // 1. Correspondance exacte
  if (rolesMap[emojiKey]) return rolesMap[emojiKey];

  // 2. Emoji personnalisé : correspondance par ID
  if (reactionEmoji?.id) {
    for (const [storedKey, entry] of Object.entries(rolesMap)) {
      if (storedKey.includes(reactionEmoji.id)) return entry;
    }
  }

  // 3. Emoji standard : normalisation sans variation selector (\uFE0F)
  const cleanKey = emojiKey.replace(/\uFE0F/g, '');
  for (const [storedKey, entry] of Object.entries(rolesMap)) {
    if (storedKey.replace(/\uFE0F/g, '') === cleanKey) return entry;
  }

  return undefined;
}

/**
 * Trouve la configuration de rôle associée à une réaction sur un message.
 * @param {string} guildId
 * @param {string} messageId
 * @param {string} emojiKey
 * @param {import('discord.js').ReactionEmoji} [reactionEmoji]
 * @returns {{ roleId: string, label?: string } | undefined}
 */
async function findRoleReaction(guildId, messageId, emojiKey, reactionEmoji) {
  const config = await loadRoleReactions(guildId);

  // 1. Messages enregistrés individuellement
  const msgRoles = config.messages?.[messageId]?.roles;
  const entryFromMsg = findRoleEntry(msgRoles, emojiKey, reactionEmoji);
  if (entryFromMsg) return entryFromMsg;

  // 2. Panneau principal
  if (config.messageId === messageId) {
    return findRoleEntry(config.roles, emojiKey, reactionEmoji);
  }

  return undefined;
}

/**
 * Associe un emoji et un rôle à un message existant spécifique.
 * @param {string} guildId
 * @param {{ channelId: string, messageId: string, emoji: string, roleId: string, label?: string }} param1
 */
async function addMessageRoleReaction(guildId, { channelId, messageId, emoji, roleId, label }) {
  return updateRoleReactions((current) => {
    if (!current.messages) current.messages = {};
    if (!current.messages[messageId]) {
      current.messages[messageId] = { channelId, roles: {} };
    }
    current.messages[messageId].channelId = channelId;
    current.messages[messageId].roles[emoji] = { roleId, label };

    // Si ce message est aussi le panneau principal, maintenir current.roles synchro
    if (current.messageId === messageId) {
      if (!current.roles) current.roles = {};
      current.roles[emoji] = { roleId, label };
    }
  }, guildId);
}

/**
 * Retire un rôle-réaction associé à un message existant spécifique.
 * @param {string} guildId
 * @param {string} messageId
 * @param {string} emoji
 * @returns {{ config: object, removed: boolean, removedKey: string | null }}
 */
async function removeMessageRoleReaction(guildId, messageId, emoji) {
  let removedKey = null;

  const config = await updateRoleReactions((current) => {
    removedKey = null; // la modification peut être relancée si la connexion coupe
    const cleanTarget = emoji.replace(/\uFE0F/g, '');

    // Suppression dans messages[messageId]
    const msgEntry = current.messages?.[messageId];
    if (msgEntry?.roles) {
      for (const key of Object.keys(msgEntry.roles)) {
        if (key === emoji || key.replace(/\uFE0F/g, '') === cleanTarget || (emoji.includes(key) && key.length > 5)) {
          delete msgEntry.roles[key];
          removedKey = key;
          break;
        }
      }
      if (Object.keys(msgEntry.roles).length === 0) {
        delete current.messages[messageId];
      }
    }

    // Si c'est aussi le panneau principal
    if (current.messageId === messageId && current.roles) {
      for (const key of Object.keys(current.roles)) {
        if (key === emoji || key.replace(/\uFE0F/g, '') === cleanTarget || (emoji.includes(key) && key.length > 5)) {
          delete current.roles[key];
          removedKey = key;
          break;
        }
      }
    }
  }, guildId);

  return { config, removed: Boolean(removedKey), removedKey };
}

/**
 * Construit l'embed listant les jeux disponibles et leur emoji.
 * @param {{ roles: Record<string, { label: string }> }} config
 * @returns {EmbedBuilder}
 */
function buildRoleReactEmbed(config) {
  const entries = Object.entries(config.roles);
  const description = entries.length
    ? entries.map(([emoji, data]) => `${emoji}  —  **${data.label}**`).join('\n')
    : 'Aucun jeu configuré pour le moment.';

  return new EmbedBuilder()
    .setTitle('🎮 Rôles par jeu')
    .setDescription(
      `Réagis avec l'emoji correspondant à un jeu pour obtenir le rôle associé (et retire ta réaction pour le retirer) !\n\n${description}`,
    )
    .setColor(0x5865f2);
}

module.exports = {
  loadRoleReactions,
  saveRoleReactions,
  updateRoleReactions,
  buildRoleReactEmbed,
  parseMessageReference,
  resolveTargetMessage,
  findRoleReaction,
  addMessageRoleReaction,
  removeMessageRoleReaction,
};
