// ============================================================
// changelog.js — Annonce automatique des nouveautés (CHANGELOG.md)
// ============================================================

const fs = require('fs');
const { EmbedBuilder } = require('discord.js');
const { CHANGELOG_FILE } = require('../config');
const { loadLogConfig, saveLogConfig } = require('./logConfig');
const { createLogger } = require('../logger');

const log = createLogger('nouveaute');

/**
 * Parse le contenu d'un CHANGELOG.md. Retourne les entrées
 * [{ version, date, author, items }] dans l'ordre du fichier (plus récente d'abord).
 * @param {string} content
 */
function parseChangelogContent(content) {
  const entries = [];
  const blocks = content.split(/^## /m).slice(1);

  for (const block of blocks) {
    const [headerLine, ...rest] = block.split('\n');
    const match = headerLine.match(/^([^\s]+)\s*-\s*(.*?)(?:\s+par\s+(.+))?$/i);
    if (!match) continue;

    const [, version, date, author] = match;
    const items = rest.filter((line) => line.trim().startsWith('-')).map((line) => line.trim().replace(/^-\s*/, ''));

    entries.push({ version: version.trim(), date: date.trim(), author: author ? author.trim() : null, items });
  }

  return entries;
}

/** Lit et parse CHANGELOG.md (liste vide si le fichier est absent). */
function parseChangelog() {
  try {
    return parseChangelogContent(fs.readFileSync(CHANGELOG_FILE, 'utf-8'));
  } catch (err) {
    if (err.code !== 'ENOENT') log.error('Lecture du CHANGELOG impossible :', err);
    return [];
  }
}

/**
 * Construit l'embed d'annonce d'une version.
 * @param {{ version: string, date: string, author: string | null, items: string[] }} entry
 */
function buildAnnouncementEmbed(entry) {
  return new EmbedBuilder()
    .setTitle(`🚀 Nouveauté — v${entry.version}`)
    .setDescription(entry.items.length > 0 ? entry.items.map((i) => `• ${i}`).join('\n') : 'Mise à jour du bot.')
    .setColor(0x5865f2)
    .setTimestamp()
    .setFooter({ text: entry.author ? `Publié le ${entry.date} par ${entry.author}` : `Publié le ${entry.date}` });
}

/**
 * Compare la dernière version du CHANGELOG à la dernière version annoncée
 * (voir logConfig.js). Si une nouvelle version est détectée, publie l'annonce dans #logs.
 * @param {import('discord.js').Client} client
 */
async function checkAndAnnounceNouveaute(client) {
  const entries = parseChangelog();
  if (entries.length === 0) return;

  const latest = entries[0];
  const logConfig = await loadLogConfig();

  if (logConfig.lastAnnouncedVersion === latest.version) return;
  if (!logConfig.logChannelId) return;

  try {
    const logChannel = await client.channels.fetch(logConfig.logChannelId);
    await logChannel.send({ embeds: [buildAnnouncementEmbed(latest)] });
    log.info(`Annonce automatique publiée pour la version ${latest.version}`);

    await saveLogConfig({ ...logConfig, lastAnnouncedVersion: latest.version });
  } catch (err) {
    log.error("Erreur lors de l'annonce automatique :", err);
  }
}

module.exports = { parseChangelog, parseChangelogContent, buildAnnouncementEmbed, checkAndAnnounceNouveaute };
