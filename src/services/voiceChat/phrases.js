// ============================================================
// phrases.js — Garde de côté la voix de chaque personne, séparément
//
// Gemini n'entend que celle qui dit « Aziz ». Son nom n'est transcrit qu'après coup : on garde
// donc le début des phrases quelques secondes, en mémoire seulement, pour le transmettre ensuite.
// ============================================================

const { FRAME_BYTES } = require('./audio');

const SILENCE = Buffer.alloc(FRAME_BYTES);
// Un silence plus long sépare deux phrases
const PHRASE_END_MS = 600;
// La transcription a du retard : la phrase d'avant compte encore si elle vient de finir
const PREVIOUS_MS = 2_000;
// 10 secondes de voix par personne
const MAX_FRAMES = 250;

class Phrases {
  constructor() {
    /** @type {Map<string, { frames: Buffer[], previous: Buffer[], previousAt: number, at: number, keep: boolean }>} */
    this.voices = new Map();
  }

  /**
   * @param {Map<string, Buffer>} frames Voix de chaque personne dans la trame en cours
   * @param {number} now
   */
  push(frames, now) {
    for (const [userId, frame] of frames) {
      const voice = this.voices.get(userId) ?? { frames: [], previous: [], previousAt: 0, at: now, keep: false };
      this.voices.set(userId, voice);
      if (now - voice.at > PHRASE_END_MS && !voice.keep) {
        voice.previous = voice.frames;
        voice.previousAt = voice.at;
        voice.frames = [];
      }
      voice.at = now;
      voice.frames = [...voice.frames, frame].slice(-MAX_FRAMES);
    }
    // Les petites pauses font partie de la phrase
    for (const [userId, voice] of this.voices) {
      if (!frames.has(userId) && voice.frames.length > 0 && now - voice.at <= PHRASE_END_MS) voice.frames.push(SILENCE);
    }
  }

  /** Cette personne vient de l'appeler et attend son tour : plus rien de ce qu'elle dit n'est oublié. */
  keep(userId, now) {
    const voice = this.voices.get(userId);
    if (!voice) return;
    // Son bavardage d'avant l'appel ne le concerne pas
    if (now - voice.previousAt > PREVIOUS_MS) voice.previous = [];
    voice.keep = true;
  }

  /** A-t-elle dit quelque chose qui n'a pas encore été transmis ? */
  has(userId) {
    const voice = this.voices.get(userId);
    return Boolean(voice && (voice.frames.length > 0 || voice.previous.length > 0));
  }

  lastVoiceAt(userId) {
    return this.voices.get(userId)?.at ?? 0;
  }

  /** Voix à transmettre maintenant ; elle ne sera pas donnée deux fois. */
  take(userId, now) {
    const voice = this.voices.get(userId);
    if (!voice) return [];
    const recent = voice.keep || now - voice.previousAt <= PREVIOUS_MS;
    const taken = [...(recent ? voice.previous : []), ...voice.frames];
    Object.assign(voice, { frames: [], previous: [], keep: false });
    return taken;
  }

  remove(userId) {
    this.voices.delete(userId);
  }
}

module.exports = { Phrases, PHRASE_END_MS };
