// ============================================================
// fingerprint.js — Compare le son d'un morceau avec un extrait de l'original
//
// On compare l'évolution des fréquences dans le temps, à plusieurs vitesses : une version
// accélérée ou ralentie ressemble à l'original seulement une fois remise à la bonne vitesse.
// Le calcul se fait dans un worker : il bloquerait sinon le son envoyé aux salons vocaux.
// ============================================================

const { Worker, isMainThread, parentPort } = require('worker_threads');

const SAMPLE_RATE = 8000;
const WINDOW = 1024;
const HOP = 640; // 80 ms
const BANDS_PER_OCTAVE = 12;
const BANDS = 48;
const LOWEST_HZ = 150;
const MAX_EXCERPT_FRAMES = 200; // 16 s
const MIN_EXCERPT_FRAMES = 100;
const SPEEDS = Array.from({ length: 25 }, (_, i) => (88 + i) / 100);
const CLEAR_MATCH = 0.55;

const hann = Float32Array.from({ length: WINDOW }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WINDOW));

/** Transformée de Fourier sur place (taille : puissance de 2). */
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let size = 2; size <= n; size *= 2) {
    const angle = (-2 * Math.PI) / size;
    for (let k = 0; k < size / 2; k++) {
      const cos = Math.cos(angle * k);
      const sin = Math.sin(angle * k);
      for (let a = k; a < n; a += size) {
        const b = a + size / 2;
        const x = re[b] * cos - im[b] * sin;
        const y = re[b] * sin + im[b] * cos;
        re[b] = re[a] - x;
        im[b] = im[a] - y;
        re[a] += x;
        im[a] += y;
      }
    }
  }
}

/** Énergie par bande (un demi-ton) et par tranche de 80 ms, centrée sur sa moyenne. */
function spectrogram(pcm) {
  const frames = Math.max(0, Math.floor((pcm.length - WINDOW) / HOP) + 1);
  const data = new Float32Array(frames * BANDS);
  const re = new Float64Array(WINDOW);
  const im = new Float64Array(WINDOW);
  const mean = new Float64Array(BANDS);

  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < WINDOW; i++) re[i] = pcm[f * HOP + i] * hann[i];
    im.fill(0);
    fft(re, im);
    let sum = 0;
    for (let b = 0; b < BANDS; b++) {
      const at = (LOWEST_HZ * 2 ** (b / BANDS_PER_OCTAVE) * WINDOW) / SAMPLE_RATE;
      const low = Math.floor(at);
      const level = (i) => Math.hypot(re[i], im[i]);
      const value = Math.log1p(level(low) * (1 - at + low) + level(low + 1) * (at - low));
      data[f * BANDS + b] = value;
      sum += value;
    }
    // Le volume ne compte pas
    for (let b = 0; b < BANDS; b++) {
      data[f * BANDS + b] -= sum / BANDS;
      mean[b] += data[f * BANDS + b] / frames;
    }
  }
  for (let i = 0; i < data.length; i++) data[i] -= mean[i % BANDS];
  return { frames, data };
}

/** Meilleure ressemblance (0 à 1) de l'extrait joué `speed` fois plus vite, décalé de `shift` demi-tons. */
function bestMatch(track, excerpt, { start, frames }, speed, shift) {
  const length = Math.floor((frames - 1) / speed);
  if (track.frames < length) return 0;
  const from = Math.max(0, shift);
  const to = BANDS + Math.min(0, shift);
  const width = to - from;
  const model = new Float32Array(length * width);
  let modelEnergy = 0;
  for (let f = 0; f < length; f++) {
    const at = start + f * speed;
    const low = Math.floor(at);
    for (let b = from; b < to; b++) {
      const i = low * BANDS + b - shift;
      const value = excerpt.data[i] * (1 - at + low) + excerpt.data[i + BANDS] * (at - low);
      model[f * width + b - from] = value;
      modelEnergy += value * value;
    }
  }

  const energy = new Float64Array(track.frames + 1);
  for (let f = 0; f < track.frames; f++) {
    let sum = 0;
    for (let b = from; b < to; b++) sum += track.data[f * BANDS + b] ** 2;
    energy[f + 1] = energy[f] + sum;
  }

  let best = 0;
  for (let offset = 0; offset + length <= track.frames; offset++) {
    let sum = 0;
    for (let f = 0; f < length; f++) {
      const row = (offset + f) * BANDS + from;
      const line = f * width;
      for (let b = 0; b < width; b++) sum += track.data[row + b] * model[line + b];
    }
    const score = sum / Math.sqrt((energy[offset + length] - energy[offset]) * modelEnergy || 1);
    if (score > best) best = score;
  }
  return best;
}

/**
 * @param {Int16Array} trackPcm Morceau entier, mono, 8 kHz
 * @param {Int16Array} excerptPcm Extrait de l'original, mono, 8 kHz
 * @returns {{ score: number, speed: number }} ressemblance, et vitesse par rapport à l'original
 */
function compare(trackPcm, excerptPcm) {
  const track = spectrogram(trackPcm);
  const excerpt = spectrogram(excerptPcm);
  const frames = Math.min(MAX_EXCERPT_FRAMES, excerpt.frames - 2);
  if (frames < MIN_EXCERPT_FRAMES) throw new Error('Extrait trop court');
  const part = { start: Math.floor((excerpt.frames - frames) / 2), frames };

  const match = (speed) => {
    // Accélérer un son le rend aussi plus aigu, sauf avec certains logiciels
    const shifts = new Set([0, Math.round(12 * Math.log2(speed))]);
    return { speed, score: Math.max(...[...shifts].map((shift) => bestMatch(track, excerpt, part, speed, shift))) };
  };
  const best = (results) => results.reduce((a, b) => (b.score > a.score ? b : a));

  // Cas courant : nettement reconnu à la vitesse normale, et moins bien juste à côté
  const near = [1, 0.98, 1.02].map(match);
  if (best(near).speed === 1 && near[0].score >= CLEAR_MATCH) return near[0];
  return best([...near, ...SPEEDS.map(match)]);
}

/** Comparaisons dans un worker, l'une après l'autre. */
class Comparator {
  constructor() {
    this.worker = new Worker(__filename);
    this.pending = new Map();
    this.nextId = 0;
    this.worker.on('message', ({ id, result, error }) =>
      error ? this.#settle(id, 'reject', new Error(error)) : this.#settle(id, 'resolve', result),
    );
    this.worker.on('error', (err) => this.#rejectAll(err));
  }

  #settle(id, how, value) {
    this.pending.get(id)?.[how](value);
    this.pending.delete(id);
  }

  #rejectAll(err) {
    for (const id of [...this.pending.keys()]) this.#settle(id, 'reject', err);
  }

  compare(track, excerpt) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ id, track, excerpt });
    });
  }

  close() {
    this.#rejectAll(new Error('Comparaison arrêtée'));
    return this.worker.terminate();
  }
}

if (!isMainThread && parentPort) {
  parentPort.on('message', ({ id, track, excerpt }) => {
    try {
      parentPort.postMessage({ id, result: compare(track, excerpt) });
    } catch (err) {
      parentPort.postMessage({ id, error: err.message });
    }
  });
}

module.exports = { Comparator, SAMPLE_RATE, compare };
