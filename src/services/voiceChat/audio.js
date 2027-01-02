// ============================================================
// audio.js — Conversions et mixage PCM pour la discussion vocale
//
//   Entrée de Gemini : PCM 16 bits, 16 kHz, mono
//   Sortie de Gemini : PCM 16 bits, 24 kHz, mono
//   Discord          : PCM 16 bits, 48 kHz, stéréo (encodé en Opus par @discordjs/voice)
// ============================================================

const FRAME_MS = 40;
const INPUT_RATE = 16_000;
const FRAME_BYTES = (INPUT_RATE / 1000) * FRAME_MS * 2;

// Avance prise avant de lire une voix : absorbe l'irrégularité du réseau (sinon la voix grésille)
const PREBUFFER_BYTES = FRAME_BYTES * 2;
const PREBUFFER_MAX_TICKS = 2;
// Au-delà d'une seconde de retard, on jette le plus ancien
const MAX_BUFFER_BYTES = INPUT_RATE * 2;

/**
 * Mélange plusieurs voix d'une même trame.
 * @param {Buffer[]} frames
 */
function mixFrames(frames) {
  const mixed = Buffer.alloc(FRAME_BYTES);
  for (let i = 0; i < FRAME_BYTES; i += 2) {
    let sum = 0;
    for (const frame of frames) sum += frame.readInt16LE(i);
    mixed.writeInt16LE(Math.max(-32768, Math.min(32767, sum)), i);
  }
  return mixed;
}

/** Lit au même rythme les voix de plusieurs personnes, séparées et mélangées. */
class VoiceMixer {
  constructor() {
    /** @type {Map<string, { data: Buffer, playing: boolean, waited: number }>} */
    this.voices = new Map();
    /** @type {string[]} ID des personnes entendues dans la dernière trame */
    this.speakers = [];
    /** @type {Map<string, Buffer>} Voix de chacune dans cette trame */
    this.frames = new Map();
    /** @type {Map<string, number>} Volume moyen de chacune dans cette trame */
    this.levels = new Map();
  }

  /**
   * @param {string} userId
   * @param {Buffer} pcm PCM 16 bits, 16 kHz, mono
   */
  push(userId, pcm) {
    const voice = this.voices.get(userId) ?? { data: Buffer.alloc(0), playing: false, waited: 0 };
    voice.data = Buffer.concat([voice.data, pcm]);
    if (voice.data.length > MAX_BUFFER_BYTES) voice.data = voice.data.subarray(voice.data.length - MAX_BUFFER_BYTES);
    this.voices.set(userId, voice);
  }

  remove(userId) {
    this.voices.delete(userId);
  }

  /**
   * Prochaine trame de FRAME_MS, complétée par du silence si besoin.
   * @returns {Buffer | null} null si personne ne parle
   */
  nextFrame() {
    this.speakers = [];
    this.levels = new Map();
    this.frames = new Map();

    for (const [userId, voice] of this.voices) {
      if (!voice.playing) {
        voice.waited++;
        if (voice.data.length < PREBUFFER_BYTES && voice.waited <= PREBUFFER_MAX_TICKS) continue;
        voice.playing = true;
      }

      const chunk = voice.data.subarray(0, FRAME_BYTES);
      voice.data = voice.data.subarray(chunk.length);
      let volume = 0;
      for (let i = 0; i + 1 < chunk.length; i += 2) volume += Math.abs(chunk.readInt16LE(i));
      this.speakers.push(userId);
      this.frames.set(userId, Buffer.concat([chunk], FRAME_BYTES));
      this.levels.set(userId, volume / (FRAME_BYTES / 2));

      if (voice.data.length === 0) this.voices.delete(userId);
    }

    return this.speakers.length > 0 ? mixFrames([...this.frames.values()]) : null;
  }
}

// On juge qui parle sur les 2 dernières secondes de voix, sans remonter à plus de 3 secondes
const TRACKED_FRAMES = 50;
const TRACKED_MS = 3_000;
// Au-delà, parler plus fort ne compte pas plus : un choc sur un micro reste un bruit bref
const MAX_LEVEL = 2_000;

/**
 * Retient qui a le plus parlé récemment : un bruit de micro ne suffit pas à changer de personne.
 * Le volume compte, sinon un micro resté ouvert (souffle, clavier) passerait pour la personne qui parle.
 */
class SpeakerTracker {
  constructor() {
    /** @type {{ ids: string[], at: number, levels?: Map<string, number> }[]} */
    this.frames = [];
  }

  /**
   * @param {string[]} ids Personnes entendues dans une trame
   * @param {number} [now]
   * @param {Map<string, number>} [levels] Volume de chacune (sans lui, toutes comptent autant)
   */
  add(ids, now = Date.now(), levels = undefined) {
    this.frames.push({ ids, at: now, levels });
    this.frames = this.frames.slice(-TRACKED_FRAMES).filter(({ at }) => now - at <= TRACKED_MS);
  }

  /**
   * @param {number} [minFrames] Nombre de trames exigé
   * @returns {string | null}
   */
  main(minFrames = 1) {
    const counts = new Map();
    const scores = new Map();
    let best = null;
    for (const { ids, levels } of this.frames) {
      for (const id of ids) {
        counts.set(id, (counts.get(id) ?? 0) + 1);
        // À égalité, la personne la plus récente l'emporte
        scores.set(id, (scores.get(id) ?? 0) + Math.min(levels?.get(id) ?? 1, MAX_LEVEL));
        if (scores.get(id) >= (scores.get(best) ?? 0)) best = id;
      }
    }
    return best && counts.get(best) >= minFrames ? best : null;
  }
}

// Pendant que le bot parle, un son plus court est pris pour un bruit
const MIN_VOICE_FRAMES = 10;
const FILTER_RESET_FRAMES = 15;

/** Pendant que le bot parle, retient les bruits brefs : envoyés à Gemini, ils couperaient sa réponse. */
class NoiseFilter {
  constructor() {
    this.held = [];
    this.open = false;
    this.quiet = 0;
  }

  /**
   * @param {Buffer | null} frame Trame du mélangeur (null : silence)
   * @param {boolean} botSpeaking
   * @returns {Buffer[]} Trames à envoyer, retard compris
   */
  push(frame, botSpeaking) {
    if (!frame) {
      if (++this.quiet >= FILTER_RESET_FRAMES) {
        this.held = [];
        this.open = false;
      }
      return [];
    }
    this.quiet = 0;
    this.held.push(frame);
    if (!botSpeaking || this.held.length >= MIN_VOICE_FRAMES) this.open = true;
    return this.open ? this.held.splice(0) : [];
  }
}

/**
 * Convertit la voix de Gemini (24 kHz mono) au format attendu par Discord (48 kHz stéréo).
 * Garde le dernier échantillon d'un morceau à l'autre pour éviter les clics aux jonctions.
 */
class OutputResampler {
  constructor() {
    this.previous = 0;
  }

  /** @param {Buffer} pcm */
  convert(pcm) {
    const samples = Math.floor(pcm.length / 2);
    const out = Buffer.alloc(samples * 8);
    for (let i = 0; i < samples; i++) {
      const sample = pcm.readInt16LE(i * 2);
      const middle = (this.previous + sample) >> 1;
      out.writeInt16LE(middle, i * 8);
      out.writeInt16LE(middle, i * 8 + 2);
      out.writeInt16LE(sample, i * 8 + 4);
      out.writeInt16LE(sample, i * 8 + 6);
      this.previous = sample;
    }
    return out;
  }
}

// Gemini garde presque le même volume quand il crie : sa voix est poussée ici
const SHOUT_GAIN = 4;
const SHOUT_PEAK = 32_000;

/**
 * Voix nettement plus forte. Les crêtes sont arrondies au lieu d'être coupées net, pour ne pas grésiller.
 * @param {Buffer} pcm PCM 16 bits
 */
function shout(pcm) {
  const out = Buffer.alloc(pcm.length - (pcm.length % 2));
  for (let i = 0; i < out.length; i += 2) {
    out.writeInt16LE(Math.round(SHOUT_PEAK * Math.tanh((pcm.readInt16LE(i) * SHOUT_GAIN) / SHOUT_PEAK)), i);
  }
  return out;
}

module.exports = { VoiceMixer, mixFrames, NoiseFilter, SpeakerTracker, OutputResampler, shout, FRAME_MS, FRAME_BYTES };
