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
 */
async function* readAudio(getUrl) {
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
  for (let i = 0; i < parts.length; i++) {
    for (let attempt = 1; ; attempt++) {
      try {
        const part = Buffer.from(await (await download(parts[i])).arrayBuffer());
        yield part;
        break;
      } catch (err) {
        if (attempt === ATTEMPTS) throw new Error(`partie ${i + 1}/${parts.length} : ${err.message}`, { cause: err });
        await wait(RETRY_MS * attempt);
        if (/^HTTP 4/.test(err.message)) ({ parts } = await open());
      }
    }
  }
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

module.exports = { openStream, parsePlaylist, readAudio };
