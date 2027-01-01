// ============================================================
// permissions.js — Contrôle d'accès des commandes slash
//
// Une commande déclare `access` :
//   - absent                            → tout le monde
//   - 'admin'                           → permission Administrateur ou rôle ADMIN_ROLE_ID
//                                     (ce rôle n'est reconnu que sur le serveur principal GUILD_ID)
//   - 'home-admin'                      → accès admin, et seulement sur le serveur principal GUILD_ID
//                                     (pour ce qui change le bot sur tous les serveurs)
//   - { mod: PermissionFlagsBits.X }    → permission X, ou accès admin
// ============================================================

const { PermissionFlagsBits } = require('discord.js');
const { ADMIN_ROLE_ID, GUILD_ID } = require('../config');

/**
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {'admin' | 'home-admin' | { mod: bigint } | undefined} access
 * @returns {boolean}
 */
function canUse(interaction, access) {
  if (!access) return true;

  const member = interaction.member;
  // Sans GUILD_ID, aucun serveur n'est « principal » : le rôle n'est alors reconnu nulle part
  const isHomeGuild = Boolean(GUILD_ID) && interaction.guildId === GUILD_ID;
  if (access === 'home-admin' && !isHomeGuild) return false;
  const hasAdminRole = isHomeGuild && Boolean(member?.roles?.cache?.has(ADMIN_ROLE_ID));
  const hasAdminPerm = Boolean(member?.permissions?.has(PermissionFlagsBits.Administrator));
  if (hasAdminRole || hasAdminPerm) return true;

  if (access === 'admin' || access === 'home-admin') return false;
  return Boolean(member?.permissions?.has(access.mod));
}

/**
 * @param {'admin' | 'home-admin' | { mod: bigint } | undefined} access
 * @returns {string}
 */
function denyMessage(access) {
  if (access === 'home-admin') {
    return "❌ Cette commande est réservée aux administrateurs du serveur principal d'Aziz.";
  }
  return access === 'admin'
    ? "❌ Tu n'as pas la permission d'utiliser cette commande (Administrateur ou rôle requis)."
    : "❌ Tu n'as pas la permission d'utiliser cette commande de modération.";
}

module.exports = { canUse, denyMessage };
