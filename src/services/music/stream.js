// ============================================================
// stream.js — Télécharge le son d'un morceau et le convertit en Opus
//
// C'est Node qui télécharge, pas ffmpeg : la version Linux de @ffmpeg-installer est compilée en
// statique et plante dès qu'elle doit résoudre un nom de domaine.
// ============================================================

const { spawn } = require('child_process');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const { setTimeout: wait } = require('timers/promises');
const ffmpegPath = require('@ffmpeg-installer/ffmpeg').path;
const { createLogger } = require('../../logger');
const { fetchWithTimeout } = require('../../utils/http');

const log = createLogger('musique');

const ATTEMPTS = 3;
const RETRY_MS = 500;
const FFMPEG_ARGS = ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-vn', '-c:a', 'libopus', '-b:a', '96k'];
// Saute le silence du début : certaines mises en ligne commencent par une minute de vide
FFMPEG_ARGS.push('-af', 'silenceremove=start_periods=1:start_threshold=-60dB');
FFMPEG_ARGS.push('-ar', '48000', '-ac', '2', '-f', 'opus', 'pipe:1');

async function download(url) {
  const response = await fetchWithTimeout(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response;
}

/** Adresses des parties d'une playlist HLS, dans l'ordre, en-tête (EXT-X-MAP) compris. */
function parsePlaylist(text, baseUrl) {
  const parts = [];
  for (const line of text.split(/\r?\n/)) {
    const uri = line.match(/^#EXT-X-MAP:.*URI="([^"]+)"/)?.[1] ?? (line && !line.startsWith('#') ? line : null);
    if (uri) parts.push(new URL(uri, baseUrl).href);
  }
  return parts;
}

/**
 * Son du morceau, partie par partie, au rythme de la lecture.
 * @param {() => Promise<string>} getUrl Les adresses expirent (longue pause) : on en redemande au besoin
 * @param {{ ahead?: number }} [options] Nombre de parties téléchargées en même temps
 */
async function* readAudio(getUrl, { ahead = 1 } = {}) {
  const open = async () => {
    const url = await getUrl();
    const response = await download(url);
    const isPlaylist = /mpegurl/i.test(response.headers.get('content-type') ?? '') || /\.m3u8?(?:\?|$)/.test(url);
    if (!isPlaylist) return { file: Buffer.from(await response.arrayBuffer()) };
    return { parts: parsePlaylist(await response.text(), url) };
  };

  const first = await open();
  if (first.file) {
    yield first.file;
    return;
  }
  let { parts } = first;
  let reopening = null;
  const reopen = async (expired) => {
    // Plusieurs parties refusées en même temps : une seule nouvelle adresse
    if (parts !== expired) return;
    reopening ??= open().finally(() => (reopening = null));
    ({ parts } = await reopening);
  };
  const fetchPart = async (i) => {
    for (let attempt = 1; ; attempt++) {
      const used = parts;
      try {
        return Buffer.from(await (await download(used[i])).arrayBuffer());
      } catch (err) {
        if (attempt === ATTEMPTS) throw new Error(`partie ${i + 1}/${used.length} : ${err.message}`, { cause: err });
        await wait(RETRY_MS * attempt);
        if (/^HTTP 4/.test(err.message)) await reopen(used);
      }
    }
  };

  const pending = [];
  for (let i = 0; i < parts.length; i++) {
    while (pending.length < ahead && i + pending.length < parts.length) {
      const part = fetchPart(i + pending.length);
      part.catch(() => {}); // l'erreur est levée plus bas, quand vient son tour
      pending.push(part);
    }
    yield await pending.shift();
  }
}

/**
 * Décode un son entier en PCM 16 bits mono, pour l'analyser.
 * @param {Iterable<Buffer> | AsyncIterable<Buffer>} source
 * @param {number} sampleRate
 * @param {AbortSignal} signal
 * @returns {Promise<Int16Array>}
 */
async function decodePcm(source, sampleRate, signal) {
  const args = ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-vn', '-ac', '1', '-ar', String(sampleRate)];
  const child = spawn(ffmpegPath, [...args, '-f', 's16le', 'pipe:1'], {
    stdio: ['pipe', 'pipe', 'ignore'],
    windowsHide: true,
    signal,
  });
  const failed = new Promise((_, reject) => child.on('error', reject));
  const chunks = [];
  const read = async () => {
    for await (const chunk of child.stdout) chunks.push(chunk);
  };
  try {
    await Promise.race([failed, Promise.all([pipeline(Readable.from(source), child.stdin, { signal }), read()])]);
  } finally {
    child.kill();
  }
  const bytes = Buffer.concat(chunks);
  // Copie : un Int16Array doit commencer à une adresse paire
  return new Int16Array(Uint8Array.from(bytes.subarray(0, bytes.length & ~1)).buffer);
}

/**
 * @param {() => Promise<string>} getUrl
 * @returns {{ output: import('stream').Readable, stop: () => void }} `output` : flux Ogg Opus
 */
function openStream(getUrl) {
  const source = Readable.from(readAudio(getUrl), { objectMode: false });
  const child = spawn(ffmpegPath, FFMPEG_ARGS, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  let stopped = false;
  let errors = '';

  child.stderr.on('data', (data) => (errors = (errors + data).slice(-500)));
  child.on('error', (err) => {
    log.error('ffmpeg ne démarre pas :', err);
    child.stdout.destroy();
  });
  child.on('close', (code, signal) => {
    if (!stopped && code !== 0) log.warn(`ffmpeg s'est arrêté (${signal ?? `code ${code}`}) ${errors.trim()}`);
  });
  pipeline(source, child.stdin).catch((err) => {
    // EPIPE : ffmpeg s'est arrêté, la raison est donnée au-dessus
    if (!stopped && err.code !== 'EPIPE' && err.code !== 'EOF') log.warn(`Téléchargement interrompu : ${err.message}`);
  });

  return {
    output: child.stdout,
    stop() {
      stopped = true;
      source.destroy();
      child.kill();
    },
  };
}

module.exports = { decodePcm, openStream, parsePlaylist, readAudio };
