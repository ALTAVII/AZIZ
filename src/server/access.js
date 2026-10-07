// ============================================================
// access.js — Vérification de l'accès au dashboard
// Un utilisateur doit être membre du serveur ET avoir le rôle ADMIN_ROLE_ID.
// ============================================================

const { DISCORD_TOKEN, GUILD_ID, ADMIN_ROLE_ID } = require('../config');
const { fetchWithTimeout } = require('../utils/http');

const DISCORD_API = 'https://discord.com/api';

/**
 * @param {string} userId
 * @returns {Promise<{ ok: true } | { ok: false, reason: 'not_member' | 'missing_role' }>}
 * @throws Si l'API Discord est injoignable
 */
async function checkDashboardAccess(userId) {
  const memberResponse = await fetchWithTimeout(`${DISCORD_API}/guilds/${GUILD_ID}/members/${userId}`, {
    headers: { authorization: `Bot ${DISCORD_TOKEN}` },
  });

  if (!memberResponse.ok) return { ok: false, reason: 'not_member' };

  const member = await memberResponse.json();
  if (!member.roles.includes(ADMIN_ROLE_ID)) return { ok: false, reason: 'missing_role' };

  return { ok: true };
}

module.exports = { DISCORD_API, checkDashboardAccess };
