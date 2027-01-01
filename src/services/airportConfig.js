// ============================================================
// airportConfig.js — Configuration des messages d'arrivée et de départ
// Dans la base, une ligne par serveur : {
//   arrivee: { channelId, couleur, titre, description, piedDePage, actif, configuredBy, pendingChannelName },
//   depart:  { channelId, couleur, titre, description, piedDePage, actif, configuredBy, pendingChannelName }
// }
// ============================================================

const { EmbedBuilder } = require('discord.js');
const { getDatabase } = require('./database');

const KIND = 'airport';

const AIRPORT_TYPES = ['arrivee', 'depart'];

const DISCORD_LIMITS = {
  title: 256,
  description: 4096,
  footer: 2048,
};

const HEX_COLOR_REGEX = /^#?[0-9a-fA-F]{6}$/;

const PRESET_COLORS = [
  { label: 'Rouge', value: '#ED4245', emoji: '🔴' },
  { label: 'Orange (Départ défaut)', value: '#D9714E', emoji: '🟠' },
  { label: 'Orange vif', value: '#E67E22', emoji: '🟧' },
  { label: 'Jaune', value: '#FEE75C', emoji: '🟡' },
  { label: 'Vert (Arrivée défaut)', value: '#57F287', emoji: '🟢' },
  { label: 'Bleu', value: '#5865F2', emoji: '🔵' },
  { label: 'Violet', value: '#9B59B6', emoji: '🟣' },
  { label: 'Rose', value: '#EB459E', emoji: '🩷' },
  { label: 'Gris', value: '#95A5A6', emoji: '⚪' },
];

const DEFAULT_BLOCKS = {
  arrivee: {
    channelId: null,
    couleur: '#57F287',
    titre: "Un nouveau membre vient d'arriver ! 🎉",
    description: 'Bienvenue {user} sur {server} ! 👋',
    piedDePage: 'Nous sommes maintenant {memberCount} membres',
    actif: false,
    configuredBy: null,
    pendingChannelName: null,
  },
  depart: {
    channelId: null,
    couleur: '#D9714E',
    titre: 'Un membre vient de partir... 😢',
    description: 'À bientôt {user} ! 👋',
    piedDePage: 'Avait rejoint le serveur il y a {joined}',
    actif: false,
    configuredBy: null,
    pendingChannelName: null,
  },
};

/** Retourne une copie fraîche des valeurs par défaut d'un bloc ('arrivee' | 'depart'). */
function defaultBlock(type) {
  return { ...DEFAULT_BLOCKS[type] };
}

/** Retourne une configuration serveur par défaut complète. */
function defaultGuildConfig() {
  return {
    arrivee: defaultBlock('arrivee'),
    depart: defaultBlock('depart'),
  };
}

/**
 * Valide et normalise une couleur hexadécimale au format `#RRGGBB`.
 * Retourne `null` si la chaîne ne correspond pas à `/^#?[0-9a-fA-F]{6}$/`.
 * @param {string} input
 * @returns {string | null}
 */
function normalizeHexColor(input) {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!HEX_COLOR_REGEX.test(trimmed)) return null;
  const hex = trimmed.startsWith('#') ? trimmed.slice(1) : trimmed;
  return `#${hex.toUpperCase()}`;
}

/**
 * Convertit une couleur hexadécimale `#RRGGBB` en entier Discord.
 * @param {string} hex
 * @returns {number | null}
 */
function hexToInt(hex) {
  const normalized = normalizeHexColor(hex);
  if (!normalized) return null;
  return Number.parseInt(normalized.slice(1), 16);
}

/** Fusionne un bloc lu dans la base avec toutes les valeurs par défaut. */
function normalizeBlock(type, rawBlock) {
  const base = defaultBlock(type);
  if (!rawBlock || typeof rawBlock !== 'object') return base;

  return {
    channelId: typeof rawBlock.channelId === 'string' ? rawBlock.channelId : null,
    couleur: normalizeHexColor(rawBlock.couleur) ?? base.couleur,
    titre: typeof rawBlock.titre === 'string' ? rawBlock.titre : base.titre,
    description: typeof rawBlock.description === 'string' ? rawBlock.description : base.description,
    piedDePage: typeof rawBlock.piedDePage === 'string' ? rawBlock.piedDePage : base.piedDePage,
    actif: Boolean(rawBlock.actif),
    configuredBy: typeof rawBlock.configuredBy === 'string' ? rawBlock.configuredBy : null,
    pendingChannelName: typeof rawBlock.pendingChannelName === 'string' ? rawBlock.pendingChannelName : null,
  };
}

/** Complète une configuration avec les valeurs par défaut de chaque champ. */
function normalizeConfig(loaded) {
  return {
    arrivee: normalizeBlock('arrivee', loaded?.arrivee),
    depart: normalizeBlock('depart', loaded?.depart),
  };
}

/** Charge la configuration d'un serveur avec valeurs par défaut pour chaque champ. */
async function loadAirportConfig(guildId) {
  const database = await getDatabase();
  return normalizeConfig(await database.getGuild(KIND, guildId));
}

/** Sauvegarde la configuration complète d'un serveur. */
async function saveAirportConfig(config, guildId) {
  const normalized = normalizeConfig(config);
  const database = await getDatabase();
  await database.setGuild(KIND, guildId, normalized);
  return normalized;
}

/** Modifie puis sauvegarde la configuration d'un serveur. */
async function updateAirportConfig(mutate, guildId) {
  const database = await getDatabase();
  return database.updateGuild(KIND, guildId, (current) => {
    const config = normalizeConfig(current);
    mutate(config);
    return normalizeConfig(config);
  });
}

/**
 * Formate en français la durée écoulée depuis `joinedTimestamp` (mois / ans / jours).
 * Gère `null` ou une date invalide.
 * @param {number | null | undefined} joinedTimestamp
 * @param {number} [now]
 * @returns {string}
 */
function formatJoinedDuration(joinedTimestamp, now = Date.now()) {
  if (typeof joinedTimestamp !== 'number' || !Number.isFinite(joinedTimestamp)) {
    return 'quelque temps';
  }

  const diffMs = now - joinedTimestamp;
  if (diffMs < 0) return 'quelque temps';
  if (diffMs < 60_000) return 'quelques secondes';
  if (diffMs < 3_600_000) {
    const minutes = Math.floor(diffMs / 60_000);
    return `${minutes} minute${minutes > 1 ? 's' : ''}`;
  }
  if (diffMs < 86_400_000) {
    const hours = Math.floor(diffMs / 3_600_000);
    return `${hours} heure${hours > 1 ? 's' : ''}`;
  }

  const d1 = new Date(joinedTimestamp);
  const d2 = new Date(now);
  let years = d2.getUTCFullYear() - d1.getUTCFullYear();
  let months = d2.getUTCMonth() - d1.getUTCMonth();
  let days = d2.getUTCDate() - d1.getUTCDate();

  if (days < 0) {
    months -= 1;
    const prevMonthDays = new Date(Date.UTC(d2.getUTCFullYear(), d2.getUTCMonth(), 0)).getUTCDate();
    days += prevMonthDays;
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }

  if (years >= 1) {
    const yearStr = `${years} an${years > 1 ? 's' : ''}`;
    return months > 0 ? `${yearStr} et ${months} mois` : yearStr;
  }
  if (months >= 1) {
    return `${months} mois`;
  }
  const safeDays = Math.max(days, 1);
  return `${safeDays} jour${safeDays > 1 ? 's' : ''}`;
}

/**
 * Remplace les variables dans un texte configuré en une passe.
 * `{joined}` n'est remplacé que pour `type === 'depart'`.
 * @param {string} template
 * @param {{ user?: string, server?: string, memberCount?: number | string, joined?: string }} context
 * @param {'arrivee' | 'depart'} type
 * @returns {string}
 */
function replaceVariables(template, context = {}, type = 'arrivee') {
  if (typeof template !== 'string') return '';
  return template.replace(/\{(user|server|memberCount|joined)\}/g, (match, key) => {
    if (key === 'joined' && type !== 'depart') return match;
    const value = context[key];
    return value !== undefined && value !== null ? String(value) : match;
  });
}

/** Tronque une chaîne à `max` caractères si nécessaire. */
function truncate(text, max) {
  if (typeof text !== 'string') return '';
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/**
 * Construit l'embed d'arrivée ou de départ en appliquant les variables et les limites Discord.
 * Si `context.userMention` est fourni, `{user}` devient une mention dans la description
 * (Discord n'affiche pas les mentions dans le titre ni le pied de page).
 * @param {{ block: object, type: 'arrivee' | 'depart', context: object, bannerAttachmentName?: string | null }} params
 * @returns {EmbedBuilder}
 */
function buildAirportEmbed({ block, type, context, bannerAttachmentName = null }) {
  const colorInt = hexToInt(block.couleur) ?? hexToInt(DEFAULT_BLOCKS[type].couleur);
  const title = truncate(replaceVariables(block.titre, context, type), DISCORD_LIMITS.title);
  const descriptionContext = { ...context, user: context.userMention ?? context.user };
  const description = truncate(
    replaceVariables(block.description, descriptionContext, type),
    DISCORD_LIMITS.description,
  );
  const footer = truncate(replaceVariables(block.piedDePage, context, type), DISCORD_LIMITS.footer);

  const embed = new EmbedBuilder().setColor(colorInt);
  if (title.trim()) embed.setTitle(title);
  if (description.trim()) embed.setDescription(description);
  if (footer.trim()) embed.setFooter({ text: footer });
  if (bannerAttachmentName) embed.setImage(`attachment://${bannerAttachmentName}`);

  return embed;
}

/**
 * Migre les blocs configurés sur `oldChannelId` vers `newChannelId` (utilisé par /clear
 * avant la suppression de l'ancien salon).
 * @param {string} guildId
 * @param {string} oldChannelId
 * @param {string} newChannelId
 * @returns {('arrivee' | 'depart')[]} types migrés
 */
async function migrateAirportChannel(guildId, oldChannelId, newChannelId) {
  if (!guildId || !oldChannelId || !newChannelId) return [];
  const current = await loadAirportConfig(guildId);
  if (!AIRPORT_TYPES.some((type) => current[type].channelId === oldChannelId)) return [];

  const migrated = [];
  await updateAirportConfig((config) => {
    migrated.length = 0; // la modification peut être relancée si la connexion coupe
    for (const type of AIRPORT_TYPES) {
      if (config[type].channelId === oldChannelId) {
        config[type].channelId = newChannelId;
        config[type].pendingChannelName = null;
        migrated.push(type);
      }
    }
  }, guildId);

  return migrated;
}

/**
 * Marque « en attente » les blocs pointant vers un salon supprimé.
 * Retourne la liste des blocs affectés avec leur `configuredBy`.
 * @param {string} guildId
 * @param {string} channelId
 * @param {string} channelName
 * @returns {{ type: 'arrivee' | 'depart', configuredBy: string | null }[]}
 */
async function markPendingOnChannelDelete(guildId, channelId, channelName) {
  if (!guildId || !channelId) return [];
  const current = await loadAirportConfig(guildId);
  if (!AIRPORT_TYPES.some((type) => current[type].channelId === channelId)) return [];

  const affected = [];
  await updateAirportConfig((config) => {
    affected.length = 0; // la modification peut être relancée si la connexion coupe
    for (const type of AIRPORT_TYPES) {
      if (config[type].channelId === channelId) {
        affected.push({ type, configuredBy: config[type].configuredBy });
        config[type].channelId = null;
        config[type].pendingChannelName = channelName;
        config[type].actif = false;
      }
    }
  }, guildId);

  return affected;
}

/**
 * Réassocie un salon nouvellement créé aux blocs en attente du même nom.
 * @param {string} guildId
 * @param {string} channelId
 * @param {string} channelName
 * @returns {('arrivee' | 'depart')[]} types réactivés
 */
async function resolvePendingOnChannelCreate(guildId, channelId, channelName) {
  if (!guildId || !channelId || !channelName) return [];
  const current = await loadAirportConfig(guildId);
  if (!AIRPORT_TYPES.some((type) => current[type].pendingChannelName === channelName)) return [];

  const restored = [];
  await updateAirportConfig((config) => {
    restored.length = 0; // la modification peut être relancée si la connexion coupe
    for (const type of AIRPORT_TYPES) {
      if (config[type].pendingChannelName === channelName) {
        config[type].channelId = channelId;
        config[type].pendingChannelName = null;
        config[type].actif = true;
        restored.push(type);
      }
    }
  }, guildId);

  return restored;
}

module.exports = {
  AIRPORT_TYPES,
  DISCORD_LIMITS,
  HEX_COLOR_REGEX,
  PRESET_COLORS,
  DEFAULT_BLOCKS,
  defaultBlock,
  defaultGuildConfig,
  normalizeHexColor,
  hexToInt,
  loadAirportConfig,
  saveAirportConfig,
  updateAirportConfig,
  formatJoinedDuration,
  replaceVariables,
  truncate,
  buildAirportEmbed,
  migrateAirportChannel,
  markPendingOnChannelDelete,
  resolvePendingOnChannelCreate,
};
