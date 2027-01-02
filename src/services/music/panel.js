// ============================================================
// panel.js — Message de contrôle de la musique : morceau en cours, file et boutons
// Un seul message par session, mis à jour à chaque changement.
// ============================================================

const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, escapeMarkdown } = require('discord.js');
const { createLogger } = require('../../logger');

const log = createLogger('musique');

const COLOR = 0xb3261e;
const QUEUE_SHOWN = 5;
const TITLE_LIMIT = 80;
const NOTICE_MS = 10_000;

const shorten = (text, limit) => (text.length > limit ? `${text.slice(0, limit - 1)}…` : text);

function formatDuration(ms) {
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** Titre d'une demande, raccourci et sans mise en forme Discord. */
function requestLabel({ title, artist }) {
  return escapeMarkdown(shorten(artist ? `${title} — ${artist}` : title, TITLE_LIMIT));
}

/** « all » : tout le monde peut cliquer, la commande vérifie que la personne est dans le vocal. */
const button = (action, emoji, label, style, disabled = false) =>
  new ButtonBuilder()
    .setCustomId(`musique-${action}-all`)
    .setEmoji(emoji)
    .setLabel(label)
    .setStyle(style)
    .setDisabled(disabled);

/** @param {import('./index').MusicSession} session */
function buildPanel(session) {
  const { current, queue, isPaused } = session;
  const embed = new EmbedBuilder().setColor(COLOR);

  if (current) {
    const { track, request } = current;
    const by = request.requestedBy ? ` · demandé par <@${request.requestedBy}>` : '';
    embed
      .setAuthor({ name: isPaused ? '⏸️ En pause' : '🎵 En ce moment' })
      .setTitle(shorten(track.title, 250))
      .setURL(track.permalink_url ?? null)
      .setDescription(
        `${escapeMarkdown(track.user?.username ?? 'Artiste inconnu')} · ${formatDuration(track.duration)}${by}`,
      );
    const cover = track.artwork_url ?? track.user?.avatar_url;
    if (cover) embed.setThumbnail(cover.replace('-large.', '-t500x500.'));
  } else {
    embed
      .setAuthor({ name: '🎵 Aziz est prêt' })
      .setTitle('Que veux-tu écouter ?')
      .setDescription(
        'Clique sur **Choisir une musique**, puis écris un titre ou colle un lien Spotify ou SoundCloud.',
      );
  }

  if (queue.length) {
    const lines = queue.slice(0, QUEUE_SHOWN).map((request, i) => `${i + 1}. ${requestLabel(request)}`);
    if (queue.length > QUEUE_SHOWN) lines.push(`… et ${queue.length - QUEUE_SHOWN} de plus`);
    embed.addFields({ name: 'Ensuite', value: lines.join('\n') });
  }
  embed.addFields({ name: 'Salon', value: `<#${session.channelId}>` });
  if (!session.deafened) {
    embed.setFooter({ text: '⚠️ Casque serveur impossible : il me faut « Mettre en sourdine des membres ».' });
  }

  const row = new ActionRowBuilder().addComponents(
    button('choisir', '🎶', 'Choisir une musique', ButtonStyle.Success),
    button('pause', isPaused ? '▶️' : '⏸️', isPaused ? 'Reprendre' : 'Pause', ButtonStyle.Secondary, !current),
    button('passer', '⏭️', 'Passer', ButtonStyle.Secondary, !current),
    button('melanger', '🔀', 'Mélanger', ButtonStyle.Secondary, queue.length < 2),
    button('stop', '⏹️', 'Stop', ButtonStyle.Danger),
  );
  return { embeds: [embed], components: [row], allowedMentions: { parse: [] } };
}

const END_TEXT = {
  idle: '👋 Plus de musique depuis un moment, j’ai quitté le vocal.',
  default: '⏹️ Musique terminée.',
};

class Panel {
  constructor() {
    this.session = null;
    this.message = null;
    this.ended = null;
    this.updating = false;
    this.outdated = false;
  }

  /** Utilise ce message comme panneau, et supprime l'ancien. */
  attach(message) {
    const old = this.message;
    this.message = message;
    if (old && old.id !== message.id) old.delete().catch((err) => log.debug(`Ancien panneau : ${err.message}`));
    // Ce qui a changé pendant l'envoi du message
    return this.refresh();
  }

  #content() {
    if (!this.ended) return buildPanel(this.session);
    return { content: `${this.ended} Écris \`/musique\` pour me faire revenir.`, embeds: [], components: [] };
  }

  /** Met le message à jour. Les changements rapprochés sont regroupés, le dernier état gagne. */
  async refresh() {
    this.outdated = true;
    if (this.updating || !this.message || !this.session) return;
    this.updating = true;
    while (this.outdated) {
      this.outdated = false;
      try {
        await this.message.edit(this.#content());
      } catch (err) {
        log.debug(`Panneau impossible à mettre à jour : ${err.message}`);
      }
    }
    this.updating = false;
  }

  /** Événements de la session (voir MusicSession). */
  handle(event, detail) {
    if (event === 'unavailable') this.#notice(`⏭️ Je n'ai pas pu jouer **${requestLabel(detail)}**, désolé.`);
    if (event === 'stopped') this.ended = END_TEXT[detail] ?? END_TEXT.default;
    return this.refresh();
  }

  /** Petit message qui s'efface tout seul. */
  async #notice(content) {
    try {
      const message = await this.message?.channel.send({ content, allowedMentions: { parse: [] } });
      if (message) setTimeout(() => message.delete().catch(() => {}), NOTICE_MS).unref();
    } catch (err) {
      log.debug(`Message impossible : ${err.message}`);
    }
  }
}

module.exports = { Panel, buildPanel, formatDuration, requestLabel, shorten };
