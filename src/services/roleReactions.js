// ============================================================
// roleReactions.js — Configuration et affichage du panneau de rôles-réactions
// Fichier : { guilds: { <guildId>: { channelId, messageId, roles: { emoji: { roleId, label } } } } }
// Un ancien fichier à plat (un seul panneau) est migré vers GUILD_ID ; sans GUILD_ID il est conservé tel quel.
// ============================================================

const { EmbedBuilder } = require('discord.js');
const { ROLE_REACTIONS_FILE, GUILD_ID } = require('../config');
const { createJsonStore } = require('../utils/jsonStore');
const { createLogger } = require('../logger');

const log = createLogger('rolereact');

const store = createJsonStore(ROLE_REACTIONS_FILE, () => ({ guilds: {} }));

const emptyConfig = () => ({ channelId: null, messageId: null, roles: {} });

let warnedLegacy = false;

/**
 * Charge le fichier en migrant l'ancien format à plat vers GUILD_ID.
 * `legacy` contient les champs de l'ancien format restés non migrés (GUILD_ID absent) :
 * ils sont réécrits à chaque sauvegarde pour ne jamais perdre l'ancien panneau.
 */
function loadAll() {
  const { guilds = {}, channelId, messageId, roles } = store.load();
  if (!roles) return { guilds, legacy: null };

  if (GUILD_ID) {
    return {
      guilds: guilds[GUILD_ID] ? guilds : { ...guilds, [GUILD_ID]: { channelId, messageId, roles } },
      legacy: null,
    };
  }

  if (!warnedLegacy) {
    warnedLegacy = true;
    log.warn('Ancien panneau de rôles-réactions détecté mais GUILD_ID est absent : il est conservé sans être migré.');
  }
  return { guilds, legacy: { channelId, messageId, roles } };
}

/** Configuration du panneau d'un serveur (par défaut : le serveur principal). */
function loadRoleReactions(guildId = GUILD_ID) {
  return { ...emptyConfig(), ...loadAll().guilds[guildId] };
}

function saveRoleReactions(config, guildId = GUILD_ID) {
  const all = loadAll();
  all.guilds[guildId] = config;
  store.save({ ...all.legacy, guilds: all.guilds });
}

/** Modifie la configuration d'un serveur et la sauvegarde. Retourne la configuration à jour. */
function updateRoleReactions(mutate, guildId = GUILD_ID) {
  const config = loadRoleReactions(guildId);
  mutate(config);
  saveRoleReactions(config, guildId);
  return config;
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
};
