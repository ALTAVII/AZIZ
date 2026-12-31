// ============================================================
// report.js — Rapport écrit des échanges avec le bot en vocal
//
// Un fichier par discussion : rapports/<serveur>/<AAAA-MM-JJ>_<HHhMMmSS>.txt
// On ne garde que ce qui concerne le bot (phrases où on l'appelle, et ses réponses),
// en texte seulement, pendant KEEP_DAYS jours. Les mêmes lignes s'affichent dans la console.
// ============================================================

const fs = require('fs');
const path = require('path');
const { ROOT } = require('../../config');
const { createLogger } = require('../../logger');
const { WAKE, ONLY_WAKE, NEW_SENTENCE_MS } = require('./wakeGate');

const log = createLogger('rapport');

const REPORTS_DIR = path.join(ROOT, 'rapports');
const KEEP_DAYS = 7;
const DAY_MS = 24 * 60 * 60_000;
// Sans réponse après ce délai, la phrase est considérée comme ignorée
const NO_REPLY_MS = 8_000;
// La transcription de la question peut arriver un peu après la réponse
const LATE_TEXT_MS = 2_500;
const MAX_TEXT = 300;

const day = (date) => date.toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
const time = (date) => date.toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris' });
const clean = (text) => text.replace(/\s+/g, ' ').trim();

// Couleurs de la console (codes ANSI) ; NO_COLOR=1 les désactive
const BOT_COLOR = 92; // vert
const MEMBER_COLORS = [96, 95, 93, 94, 91, 36, 35, 33]; // cyan, magenta, jaune, bleu, rouge…
const paint = (text, color) => (process.env.NO_COLOR ? text : `\x1b[1;${color}m${text}\x1b[0m`);

class ConversationReport {
  /**
   * @param {string} guildId
   * @param {string} [dir]
   */
  constructor(guildId, dir = REPORTS_DIR) {
    const now = new Date();
    const startedAt = time(now).replace(':', 'h').replace(':', 'm');
    this.dir = path.join(dir, guildId);
    /** @type {Map<string, number>} Couleur de chaque personne, dans l'ordre où elles parlent */
    this.colors = new Map([['Aziz', BOT_COLOR]]);
    this.file = path.join(this.dir, `${day(now)}_${startedAt}.txt`);
    this.#reset();
  }

  #reset() {
    clearTimeout(this.timer);
    /** @type {{ name: string, text: string }[]} */
    this.heardParts = [];
    /** @type {string[]} */
    this.notes = [];
    this.reply = '';
    this.earText = '';
    this.cut = false;
    this.delayMs = null;
  }

  #flushIn(ms) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), ms);
    this.timer.unref();
  }

  /** Morceau de transcription de ce que le bot a entendu. */
  heard(text, name) {
    const now = Date.now();
    const sameSentence = now - (this.lastHeardAt ?? 0) <= NEW_SENTENCE_MS;
    this.lastHeardAt = now;
    const last = this.heardParts.at(-1);
    if (sameSentence && last?.name === name) last.text = (last.text + text).slice(-MAX_TEXT);
    else this.heardParts.push({ name, text: text.slice(-MAX_TEXT) });
    if (!this.reply) this.#flushIn(NO_REPLY_MS);
  }

  /**
   * Morceau de transcription de la réponse du bot.
   * @param {string} text
   * @param {number} delayMs Temps écoulé depuis la dernière voix entendue
   * @param {string} [earText] Ce que l'oreille de la personne a compris, et qui l'a fait répondre
   */
  said(text, delayMs, earText = '') {
    this.earText ||= earText;
    clearTimeout(this.timer);
    this.delayMs ??= delayMs;
    this.reply += text;
  }

  /** Détail ajouté à l'échange en cours. */
  note(text) {
    this.notes.push(text);
  }

  replyDone() {
    if (!this.reply) return;
    this.reply += ' '; // une autre réponse peut suivre
    this.#flushIn(LATE_TEXT_MS);
  }

  /** La réponse a été jetée : on le signale sans noter ce qui s'est dit. */
  replyBlocked() {
    this.reply = '';
    this.delayMs = null;
    this.notes = [];
    // Garde seulement un appel arrivé entre-temps
    if (!this.heardParts.some(({ text }) => WAKE.test(text))) this.heardParts = [];
    this.#flushIn(NO_REPLY_MS);
    this.#write(["🔇 réponse bloquée : son nom n'a pas été entendu"]);
  }

  /** Réponse jamais jouée, remplacée par celle à l'appel qui vient d'arriver. */
  replyStale() {
    this.reply = '';
    this.delayMs = null;
    if (this.heardParts.length > 0) this.#flushIn(NO_REPLY_MS);
  }

  replyCut() {
    if (!this.reply) return;
    this.cut = true;
    this.flush();
  }

  /**
   * Écrit l'échange en cours, ou l'oublie s'il ne concerne pas le bot.
   * @param {boolean} [obeyed] Le bot a obéi au lieu de répondre
   */
  flush(obeyed = false) {
    const { reply, cut, delayMs, heardParts, notes, earText } = this;
    const called = heardParts.some(({ text }) => WAKE.test(text));
    // Seules les phrases où on l'appelle le concernent, et celle qui suit un « Aziz » tout seul
    const parts = called
      ? heardParts.filter(({ text }, i) => WAKE.test(text) || ONLY_WAKE.test(heardParts[i - 1]?.text ?? ''))
      : heardParts.slice(-1);
    this.#reset();
    if (!reply && !called) return;

    const lines = parts.map(({ name, text }) => ({ name, text: clean(text) })).concat(notes);
    // Les deux transcriptions diffèrent : montre celle qui a compté
    if (!called && parts.length > 0 && WAKE.test(earText))
      lines.push(`👂 son oreille a compris : « ${clean(earText)} »`);
    if (!reply && !obeyed) lines.push('⚠️ pas de réponse');
    if (reply) {
      const details = [parts.length > 0 && `${(delayMs / 1000).toFixed(1)} s`, cut && 'coupé'].filter(Boolean);
      lines.push({ name: 'Aziz', text: `${clean(reply)}${details.length > 0 ? ` (${details.join(', ')})` : ''}` });
    }
    this.#write(lines);
  }

  /** Note un événement (arrivée, départ, panne…). `obeyed` : c'est la réaction à la phrase en cours. */
  event(text, obeyed = false) {
    this.flush(obeyed);
    this.#write([`— ${text}`]);
  }

  #colorOf(name) {
    if (!this.colors.has(name)) this.colors.set(name, MEMBER_COLORS[(this.colors.size - 1) % MEMBER_COLORS.length]);
    return this.colors.get(name);
  }

  /** @param {(string | { name: string, text: string })[]} lines */
  #write(lines) {
    // Aussi dans la console, pour suivre la discussion en direct
    for (const line of lines) {
      log.info(line.name ? `${paint(line.name, this.#colorOf(line.name))} : ${line.text}` : line);
    }
    const now = new Date();
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      const content = lines
        .map((line) => `${time(now)}  ${line.name ? `${line.name} : ${line.text}` : line}\n`)
        .join('');
      fs.appendFileSync(this.file, content);
    } catch (err) {
      log.warn(`Écriture du rapport impossible : ${err.message}`);
    }
  }
}

/** Rapports disponibles pour un serveur, du plus ancien au plus récent. */
function listReports(guildId, dir = REPORTS_DIR) {
  const folder = path.join(dir, guildId);
  if (!fs.existsSync(folder)) return [];
  return fs
    .readdirSync(folder)
    .filter((name) => /^\d{4}-\d\d-\d\d(_\d\dh\d\dm\d\d)?\.txt$/.test(name))
    .sort()
    .map((name) => path.join(folder, name));
}

/** Supprime les rapports de plus de KEEP_DAYS jours. */
function deleteOldReports(now = Date.now(), dir = REPORTS_DIR) {
  if (!fs.existsSync(dir)) return;
  const oldest = day(new Date(now - KEEP_DAYS * DAY_MS));
  for (const guildId of fs.readdirSync(dir)) {
    for (const file of listReports(guildId, dir)) {
      if (path.basename(file).slice(0, oldest.length) < oldest) fs.rmSync(file, { force: true });
    }
  }
}

/** Nettoie au démarrage, puis chaque jour. */
function startReportCleanup() {
  const run = () => {
    try {
      deleteOldReports();
    } catch (err) {
      log.warn(`Nettoyage des rapports impossible : ${err.message}`);
    }
  };
  run();
  setInterval(run, DAY_MS).unref();
}

module.exports = { ConversationReport, listReports, deleteOldReports, startReportCleanup };
