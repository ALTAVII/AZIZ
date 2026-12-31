// ============================================================
// ears.js — Une oreille (transcription) par personne, pour savoir QUI dit « Aziz »
//
// Gemini reçoit toutes les voix mélangées : impossible d'y retrouver qui l'a appelé.
// Ici, chaque voix est transcrite à part, y compris pendant que le bot parle.
// ============================================================

const { EventEmitter } = require('events');
const { createLogger } = require('../../logger');
const { FRAME_BYTES, FRAME_MS } = require('./audio');
const { NameSpotter } = require('./wakeGate');

const log = createLogger('oreilles');

const SILENCE = Buffer.alloc(FRAME_BYTES);
const MAX_EARS = 4;
// Un silence plus long termine la phrase
const PHRASE_END_MS = 600;
// Au-delà, l'oreille est fermée ; elle se rouvre dès que la personne reparle
const IDLE_MS = 60_000;
// Google limite une transcription à 10 minutes : on la renouvelle avant, entre deux phrases
const MAX_AGE_MS = 8 * 60_000;
const RETRY_MS = 60_000;
// Voix gardée le temps que la connexion s'ouvre (5 s)
const MAX_WAITING_FRAMES = 125;

/** Événement : 'text' ({ userId, text, final, isNew }), isNew : son nom vient d'être dit. */
class Ears extends EventEmitter {
  /** @param {(() => import('./geminiLive').GeminiLive)} createClient */
  constructor(createClient) {
    super();
    this.createClient = createClient;
    /** @type {Map<string, { client: import('./geminiLive').GeminiLive, spotter: NameSpotter, waiting: Buffer[], openedAt: number, lastVoiceAt: number, phraseStartedAt: number, talking: boolean }>} */
    this.ears = new Map();
    /** @type {Map<string, number>} Personnes sans oreille, et quand réessayer */
    this.deaf = new Map();
  }

  /** Toutes ces personnes sont-elles écoutées à part ? */
  covers(userIds) {
    return userIds.every((id) => this.ears.has(id));
  }

  phraseStartedAt(userId) {
    return this.ears.get(userId)?.phraseStartedAt ?? 0;
  }

  lastVoiceAt(userId) {
    return this.ears.get(userId)?.lastVoiceAt ?? 0;
  }

  /** @param {Map<string, Buffer>} voices Voix de chaque personne dans la trame en cours */
  hear(voices, now = Date.now()) {
    for (const [userId, frame] of voices) {
      const ear = this.ears.get(userId) ?? this.#open(userId, now);
      if (!ear) continue;
      if (!ear.talking) {
        ear.spotter.reset();
        ear.phraseStartedAt = now;
      }
      ear.talking = true;
      ear.lastVoiceAt = now;
      this.#send(ear, frame);
    }

    for (const [userId, ear] of this.ears) {
      if (voices.has(userId)) continue;
      const quietMs = now - ear.lastVoiceAt;
      if (ear.talking) {
        this.#send(ear, SILENCE);
        if (quietMs < PHRASE_END_MS) continue;
        ear.talking = false;
        if (ear.client.isOpen) ear.client.endAudio();
      } else if (quietMs >= IDLE_MS || (now - ear.openedAt >= MAX_AGE_MS && quietMs >= PHRASE_END_MS + 40 * FRAME_MS)) {
        this.#remove(userId);
      }
    }
  }

  #send(ear, frame) {
    if (ear.client.isOpen) ear.client.sendAudio(frame);
    else ear.waiting = [...ear.waiting, frame].slice(-MAX_WAITING_FRAMES);
  }

  #open(userId, now) {
    if (now < (this.deaf.get(userId) ?? 0)) return null;
    if (this.ears.size >= MAX_EARS) {
      // La place de la personne silencieuse depuis le plus longtemps
      const [oldest] = [...this.ears]
        .filter(([, e]) => !e.talking)
        .sort(([, a], [, b]) => a.lastVoiceAt - b.lastVoiceAt);
      if (!oldest) return null;
      this.#remove(oldest[0]);
    }

    const client = this.createClient();
    const ear = {
      client,
      spotter: new NameSpotter(),
      waiting: [],
      openedAt: now,
      lastVoiceAt: now,
      phraseStartedAt: now,
      talking: false,
    };
    this.ears.set(userId, ear);
    const flush = () => {
      for (const frame of ear.waiting.splice(0)) client.sendAudio(frame);
      if (!ear.talking) client.endAudio();
    };
    const emit = (text, final) => {
      if (this.ears.get(userId) !== ear) return;
      this.emit('text', { userId, text, final, isNew: ear.spotter.spot(text, final) });
    };
    const fail = (reason) => {
      if (this.ears.get(userId) !== ear) return;
      log.warn(`Oreille indisponible : ${reason}`);
      this.#remove(userId);
      this.deaf.set(userId, Date.now() + RETRY_MS);
    };
    client.on('interim', (text) => emit(text, false));
    client.on('heard', (text) => emit(text, true));
    client.on('reconnected', flush);
    client.on('closed', () => fail('connexion perdue'));
    client.connect().then(
      () => {
        log.info(`Oreille prête (${this.ears.size}/${MAX_EARS})`);
        flush();
      },
      (err) => fail(err.message),
    );
    return ear;
  }

  #remove(userId) {
    const ear = this.ears.get(userId);
    this.ears.delete(userId);
    ear?.client.close();
  }

  close() {
    for (const userId of [...this.ears.keys()]) this.#remove(userId);
  }
}

module.exports = { Ears };
