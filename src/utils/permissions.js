// ============================================================
// permissions.js — Contrôle d'accès des commandes slash
//
// Une commande déclare `access` :
//   - absent                            → tout le monde
//   - 'admin'                           → permission Administrateur ou rôle ADMIN_ROLE_ID
//   - { mod: PermissionFlagsBits.X }    → permission X, ou accès admin
// ============================================================

const { PermissionFlagsBits } = require('discord.js');
const { ADMIN_ROLE_ID } = require('../config');

/**
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {'admin' | { mod: bigint } | undefined} access
 * @returns {boolean}
 */
function canUse(interaction, access) {
  if (!access) return true;

  const member = interaction.member;
  const hasAdminRole = Boolean(member?.roles?.cache?.has(ADMIN_ROLE_ID));
  const hasAdminPerm = Boolean(member?.permissions?.has(PermissionFlagsBits.Administrator));
  if (hasAdminRole || hasAdminPerm) return true;

  if (access === 'admin') return false;
  return Boolean(member?.permissions?.has(access.mod));
}

/**
 * @param {'admin' | { mod: bigint } | undefined} access
 * @returns {string}
 */
function denyMessage(access) {
  return access === 'admin'
    ? "❌ Tu n'as pas la permission d'utiliser cette commande (Administrateur ou rôle requis)."
    : "❌ Tu n'as pas la permission d'utiliser cette commande de modération.";
}

module.exports = { canUse, denyMessage };
