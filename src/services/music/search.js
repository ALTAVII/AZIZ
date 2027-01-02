// ============================================================
// search.js — Trouve la musique demandée : lien Spotify, lien SoundCloud ou titre
//
// Spotify ne fournit pas le son : on y lit seulement le titre, l'artiste et la durée, puis on
// cherche le morceau sur SoundCloud. Les versions chiffrées (DRM) et les extraits de 30 s sont
// écartés : on prend alors la mise en ligne la plus proche de l'original.
//
// Une demande (« request ») : { title, artist?, durationMs?, track? }, `track` étant le morceau
// SoundCloud s'il est déjà connu.
// ============================================================

const { Soundcloud } = require('soundcloud.ts');
const { createLogger } = require('../../logger');
const { fetchWithTimeout } = require('../../utils/http');

const log = createLogger('musique');
const soundcloud = new Soundcloud();

const API_TIMEOUT_MS = 15_000;
const SEARCH_LIMIT = 30;
// Nombre de morceaux que SoundCloud accepte de détailler en une requête
const TRACKS_PER_REQUEST = 50;
// Au-delà, c'est un mix ou un album entier
const MAX_DURATION_MS = 2 * 60 * 60_000;
const PLAYABLE_PROTOCOLS = ['progressive', 'hls'];

// Mots qui annoncent une autre version que l'original
const VARIANT =
  /\b(?:remix+|rmx|rx|mix|rework|blend|slowed|sped|speed|nightcore|cover|reverb|edit|mashup|bootleg|instrumental|karaoke|live|8d|boosted|extended|remake|flip|hardtek|tekno|parodie|parody|type beat|acapella|acoustic|version)\b/g;

/** Erreur dont le message est affiché tel quel à la personne. */
class MusicError extends Error {}

const normalize = (text) =>
  text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
const wordsOf = (text) => normalize(text).split(' ').filter(Boolean);

/** Retire ce que les mises en ligne n'écrivent pas : « (feat. X) », « - Remastered 2011 », « - From "…" ». */
const cleanTitle = (title) =>
  title
    .replace(/\s*[([](?:feat|ft|with|avec)\b[^)\]]*[)\]]/gi, '')
    .replace(/\s+-\s+(?:.*\bremaster(?:ed)?\b.*|from .*|single version|radio edit)$/i, '')
    .trim() || title;

/** @returns {{ source: 'spotify' | 'soundcloud', type?: string, id?: string, url: URL } | null} null : ce n'est pas un lien */
function parseLink(text) {
  let url;
  try {
    url = new URL(text.trim());
  } catch {
    return null;
  }
  if (!['http:', 'https:'].includes(url.protocol)) return null;
  if (url.hostname === 'open.spotify.com') {
    const [, type, id] = url.pathname.match(/^\/(?:intl-[a-z-]+\/)?(track|album|playlist)\/([A-Za-z0-9]+)\/?$/i) ?? [];
    if (type) return { source: 'spotify', type: type.toLowerCase(), id, url };
    throw new MusicError('Je ne lis que les liens Spotify de titre, d’album ou de playlist.');
  }
  if (/^(?:www\.|m\.|on\.)?soundcloud\.com$/.test(url.hostname)) return { source: 'soundcloud', url };
  throw new MusicError('Je ne lis que les liens **Spotify** et **SoundCloud**. Sinon, écris simplement le titre.');
}

// ---------------------------------------------------------------- Spotify

/** Lit la page du lecteur intégré de Spotify, publique et sans compte. */
function parseSpotifyPage(html) {
  const json = html.match(/<script id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s)?.[1];
  const entity = json && JSON.parse(json).props?.pageProps?.state?.data?.entity;
  if (!entity) return null;
  if (entity.type === 'track') {
    const artist = entity.artists?.map(({ name }) => name).join(', ') ?? '';
    const request = { title: entity.name, artist, durationMs: entity.duration };
    const previewUrl = entity.audioPreview?.url;
    if (previewUrl?.startsWith('https://p.scdn.co/')) request.previewUrl = previewUrl;
    return { name: null, requests: [request] };
  }
  const requests = (entity.trackList ?? [])
    .filter((item) => item.title)
    .map((item) => ({
      title: item.title,
      artist: (item.subtitle ?? '').replace(/\u00a0/g, ' '),
      durationMs: item.duration,
    }));
  return { name: entity.name, requests };
}

async function readSpotify({ type, id }) {
  const response = await fetchWithTimeout(`https://open.spotify.com/embed/${type}/${id}`);
  if (!response.ok) throw new Error(`Spotify a répondu HTTP ${response.status}`);
  const result = parseSpotifyPage(await response.text());
  if (!result?.requests.length) throw new MusicError('Ce lien Spotify est introuvable, privé ou vide.');
  return result;
}

// ------------------------------------------------------------- SoundCloud

function withTimeout(promise) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('SoundCloud ne répond pas')), API_TIMEOUT_MS);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** Appelle SoundCloud ; si sa clé publique a changé, en reprend une et réessaie une fois. */
async function callSoundcloud(request) {
  try {
    return await withTimeout(request(soundcloud.api));
  } catch (err) {
    if (!/Status code 40[13]/.test(err.message)) throw err;
    log.debug('Clé SoundCloud refusée, nouvelle clé demandée');
    await withTimeout(soundcloud.api.getClientId(true));
    return withTimeout(request(soundcloud.api));
  }
}

/** Flux lisible d'un morceau : ni chiffré, ni réduit à un extrait. `light` : le moins lourd à télécharger. */
function pickTranscoding(track, { light = false } = {}) {
  if (track.policy === 'BLOCK' || track.policy === 'SNIP') return null;
  const playable = (track.media?.transcodings ?? []).filter(
    ({ format, snipped }) => !snipped && PLAYABLE_PROTOCOLS.includes(format.protocol),
  );
  // Meilleure qualité d'abord (aac_160k), le fichier entier sinon
  return playable.find(({ preset }) => preset?.includes(light ? '96' : '160')) ?? playable[0] ?? null;
}

const toRequest = (track) => ({
  title: track.title,
  artist: track.user?.username ?? '',
  durationMs: track.duration,
  track,
});

async function readSoundcloud({ url }) {
  let target = url;
  if (url.hostname === 'on.soundcloud.com') {
    // Lien court de l'application : il redirige vers le vrai
    const response = await fetchWithTimeout(url);
    await response.body?.cancel();
    target = new URL(response.url);
    if (!/(?:^|\.)soundcloud\.com$/.test(target.hostname)) throw new MusicError('Ce lien SoundCloud est invalide.');
  }

  let item;
  try {
    item = await callSoundcloud((api) => api.getV2('resolve', { url: target.href }));
  } catch (err) {
    if (/Status code 404/.test(err.message)) throw new MusicError('Ce lien SoundCloud est introuvable ou privé.');
    throw err;
  }

  if (item.kind === 'track') {
    if (!pickTranscoding(item)) {
      throw new MusicError('SoundCloud protège ce morceau, je ne peux pas le jouer. Essaie avec son titre.');
    }
    return { name: null, requests: [toRequest(item)] };
  }
  if (item.kind !== 'playlist') throw new MusicError('Donne-moi le lien d’un morceau ou d’une playlist.');

  // SoundCloud ne détaille que les premiers morceaux d'une playlist, les autres n'ont que leur ID
  const known = new Map(item.tracks.filter((track) => track.title).map((track) => [track.id, track]));
  const missing = item.tracks.map(({ id }) => id).filter((id) => !known.has(id));
  for (let i = 0; i < missing.length; i += TRACKS_PER_REQUEST) {
    const ids = missing.slice(i, i + TRACKS_PER_REQUEST).join(',');
    for (const track of await callSoundcloud((api) => api.getV2('tracks', { ids }))) known.set(track.id, track);
  }
  const requests = item.tracks
    .map(({ id }) => known.get(id))
    .filter((track) => track && pickTranscoding(track))
    .map(toRequest);
  if (!requests.length) throw new MusicError('Aucun morceau de cette playlist ne peut être joué.');
  return { name: item.title, requests };
}

/**
 * Note un résultat de recherche. null : ce n'est pas le bon morceau.
 * @param {object} track Morceau SoundCloud
 * @param {{ title: string, artist?: string, durationMs?: number }} request
 */
function scoreTrack(track, { title, artist = '', durationMs }) {
  const uploader = track.user?.username ?? '';
  const found = new Set(wordsOf(`${track.title} ${uploader}`));
  const wanted = wordsOf(title);
  const matching = wanted.filter((word) => found.has(word)).length;
  if (wanted.length && matching / wanted.length < 0.6) return null;
  let score = (matching / (wanted.length || 1)) * 4;

  const artistNames = artist.split(',').map(normalize).filter(Boolean);
  if (artistNames.length) {
    const foundText = ` ${normalize(`${track.title} ${uploader}`)} `;
    if (foundText.includes(` ${artistNames[0]} `)) score += 3;
    if (artistNames.includes(normalize(uploader))) score += 2;
  }

  const asked = ` ${normalize(`${title} ${artist}`)} `;
  const variants = new Set(normalize(track.title).match(VARIANT) ?? []);
  for (const variant of variants) if (!asked.includes(` ${variant} `)) score -= 3;

  // « Titre (DJ X 2024 free download) » : plus il y a de mots en trop, moins c'est l'original
  const extra = wordsOf(track.title).filter((word) => !asked.includes(` ${word} `)).length;
  score -= Math.min(3, extra * 0.4);

  if (durationMs) {
    const gap = Math.abs(track.duration - durationMs);
    if (gap <= 3_000) score += 3;
    // Quelques secondes d'écart : souvent une mise en ligne légèrement accélérée ou ralentie
    else if (gap <= 12_000) score -= 1;
    else score -= Math.min(4, 1 + gap / 30_000);
  }
  // À égalité, la version la plus écoutée
  return score + Math.log10((track.playback_count ?? 0) + 1) * 0.3;
}

/** @returns {object[]} les morceaux lisibles, du plus proche de la demande au moins proche */
function rankTracks(tracks, request) {
  return tracks
    .filter((track) => track.duration <= MAX_DURATION_MS && pickTranscoding(track))
    .map((track) => ({ track, score: scoreTrack(track, request) }))
    .filter(({ score }) => score !== null)
    .sort((a, b) => b.score - a.score)
    .map(({ track }) => track);
}

// -------------------------------------------------------------- Interface

async function search(request) {
  const cleaned = { ...request, title: cleanTitle(request.title) };
  const q = [cleaned.artist?.split(',')[0], cleaned.title].filter(Boolean).join(' ');
  const { collection } = await callSoundcloud((api) => api.getV2('search/tracks', { q, limit: SEARCH_LIMIT }));
  return rankTracks(collection ?? [], cleaned);
}

/** Meilleurs résultats pour un titre écrit à la main. */
const searchTracks = async (title, count) => (await search({ title })).slice(0, count);

/** Cherche sur SoundCloud le morceau d'une demande. @returns {Promise<object | null>} */
const findTrack = async (request) => request.track ?? (await search(request))[0] ?? null;

/** Morceau SoundCloud à partir de son ID (résultat choisi dans une liste). */
async function getTrack(id) {
  const [track] = await callSoundcloud((api) => api.getV2('tracks', { ids: id }));
  if (!track || !pickTranscoding(track)) throw new MusicError('Ce morceau n’est plus disponible.');
  return track;
}

const isLink = (input) => /^https?:\/\//i.test(input.trim());

/**
 * Lit un lien. Les morceaux Spotify ne sont pas encore cherchés sur SoundCloud : ils le sont au moment de les jouer.
 * @param {string} input
 * @returns {Promise<{ name: string | null, requests: object[] }>}
 */
async function resolveLink(input) {
  const link = parseLink(input);
  if (!link) throw new MusicError('Ce lien est invalide.');
  if (link.source === 'soundcloud') return readSoundcloud(link);
  return readSpotify(link);
}

/**
 * Versions d'un seul morceau, à faire choisir : titre écrit à la main, ou lien Spotify d'un morceau.
 * @returns {Promise<{ request: object, tracks: object[] } | null>} null : lien à ajouter directement (resolveLink)
 */
async function findVersions(input, count) {
  let request = { title: input.trim() };
  if (isLink(input)) {
    const link = parseLink(input);
    if (link?.source !== 'spotify' || link.type !== 'track') return null;
    [request] = (await readSpotify(link)).requests;
  }
  return { request, tracks: (await search(request)).slice(0, count) };
}

/** Adresse du flux audio : valable peu de temps, à demander juste avant de jouer. */
async function getStreamUrl(track, transcoding = pickTranscoding(track)) {
  if (!transcoding) throw new Error('Aucun flux lisible');
  const params = track.track_authorization ? { track_authorization: track.track_authorization } : {};
  const { url } = await callSoundcloud((api) => api.getURL(transcoding.url, { ...params }));
  if (!url?.startsWith('https://')) throw new Error('Adresse du flux absente');
  return url;
}

module.exports = {
  MusicError,
  cleanTitle,
  findTrack,
  findVersions,
  getStreamUrl,
  getTrack,
  isLink,
  parseLink,
  parseSpotifyPage,
  pickTranscoding,
  rankTracks,
  resolveLink,
  searchTracks,
};
