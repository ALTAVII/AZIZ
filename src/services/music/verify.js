// ============================================================
// verify.js — Écoute les versions trouvées et les compare à l'extrait officiel de Spotify
// (30 s, public), pour repérer l'original parmi les remix, instrumentales et versions accélérées.
// ============================================================

const { availableParallelism } = require('os');
const { createLogger } = require('../../logger');
const { downloadBuffer } = require('../../utils/http');
const { Comparator, SAMPLE_RATE } = require('./fingerprint');
const { getStreamUrl, pickTranscoding } = require('./search');
const { decodePcm, readAudio } = require('./stream');

const log = createLogger('musique');

const DEADLINE_MS = 15_000;
const PARALLEL = 3;
const PARTS_AHEAD = 6;
// Inutile d'écouter le reste une fois ces originaux trouvés
const ENOUGH_ORIGINALS = 2;
const MAX_CHECKED_MS = 10 * 60_000;
// Mesuré sur une quarantaine de versions : originaux à partir de 0,57 ; reprises et remix proches vers 0,5
const SAME_SOUND = 0.55;
const OTHER_SOUND = 0.35;
const SPEED_MARGIN = 0.015;
const CACHE_SIZE = 200;

/** @type {Map<string, Promise<object[]>>} extrait → versions vérifiées */
const cache = new Map();

/**
 * @param {{ score: number, speed: number }} result
 * @returns {{ status: 'original' | 'altered' | 'close' | 'unknown' | 'other', speed?: number }}
 */
function judge({ score, speed }) {
  if (score >= SAME_SOUND) {
    return Math.abs(speed - 1) <= SPEED_MARGIN ? { status: 'original' } : { status: 'altered', speed };
  }
  return { status: score < OTHER_SOUND ? 'other' : 'close' };
}

const ORDER = ['original', 'altered', 'close', 'unknown', 'other'];

/** L'original d'abord ; à égalité, l'ordre de la recherche est gardé. */
const sortVersions = (versions) =>
  [...versions].sort((a, b) => ORDER.indexOf(a.check.status) - ORDER.indexOf(b.check.status));

const decode = (source, signal) => decodePcm(source, SAMPLE_RATE, signal);

async function check(tracks, previewUrl) {
  const signal = AbortSignal.timeout(DEADLINE_MS);
  const versions = tracks.map((track) => ({ track, check: { status: 'unknown' } }));
  // Un cœur reste libre pour le bot, s'il y en a plusieurs
  const workers = Math.min(PARALLEL, Math.max(1, availableParallelism() - 1));
  const comparators = Array.from({ length: workers }, () => new Comparator());
  let lastError = null;
  let checked = 0;
  const stop = () => Promise.all(comparators.map((comparator) => comparator.close()));
  signal.addEventListener('abort', stop);

  try {
    const excerpt = await decode([await downloadBuffer(previewUrl)], signal);
    const waiting = versions.filter(({ track }) => track.duration <= MAX_CHECKED_MS);
    const isEnough = () => versions.filter((v) => v.check.status === 'original').length >= ENOUGH_ORIGINALS;
    const work = async (_, n) => {
      const comparator = comparators[n % comparators.length];
      for (let version = waiting.shift(); version && !signal.aborted && !isEnough(); version = waiting.shift()) {
        const { track } = version;
        try {
          // La qualité ne change rien à la comparaison : le flux le plus léger suffit
          const getUrl = () => getStreamUrl(track, pickTranscoding(track, { light: true }));
          const sound = await decode(readAudio(getUrl, { ahead: PARTS_AHEAD }), signal);
          const match = await comparator.compare(sound, excerpt);
          log.debug(`Comparé : ${track.title} → ${match.score.toFixed(2)} à x${match.speed}`);
          version.check = judge(match);
          checked++;
        } catch (err) {
          lastError = err;
          log.debug(`Vérification impossible (${track.title}) : ${err.message}`);
        }
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, work));
  } finally {
    signal.removeEventListener('abort', stop);
    await stop();
  }
  if (!checked && lastError) log.warn(`Aucune version n'a pu être vérifiée : ${lastError.message}`);
  return { versions: sortVersions(versions), complete: checked > 0 && !signal.aborted };
}

/**
 * Vérifie les versions d'un morceau. Ne rejette jamais : sans vérification, l'ordre est inchangé.
 * @param {object[]} tracks Morceaux SoundCloud
 * @param {string} [previewUrl] Extrait de l'original
 * @returns {Promise<{ track: object, check: ReturnType<typeof judge> }[]>}
 */
async function verifyVersions(tracks, previewUrl) {
  const unchecked = tracks.map((track) => ({ track, check: { status: 'unknown' } }));
  if (!previewUrl || !tracks.length) return unchecked;
  // Deux demandes du même morceau en même temps : une seule vérification
  if (!cache.has(previewUrl)) {
    if (cache.size >= CACHE_SIZE) cache.delete(cache.keys().next().value);
    cache.set(previewUrl, check(tracks, previewUrl));
  }
  try {
    const { versions, complete } = await cache.get(previewUrl);
    if (!complete) cache.delete(previewUrl);
    return versions;
  } catch (err) {
    cache.delete(previewUrl);
    log.warn(`Comparaison avec l'extrait Spotify impossible : ${err.message}`);
    return unchecked;
  }
}

module.exports = { judge, sortVersions, verifyVersions };
