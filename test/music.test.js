const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const { PermissionFlagsBits } = require('discord.js');
const music = require('../src/services/music');
const { decodePcm, openStream, parsePlaylist, readAudio } = require('../src/services/music/stream');
const { compare } = require('../src/services/music/fingerprint');
const { judge, sortVersions, verifyVersions } = require('../src/services/music/verify');
const { buildPanel } = require('../src/services/music/panel');
const {
  MusicError,
  cleanTitle,
  findVersions,
  parseLink,
  parseSpotifyPage,
  rankTracks,
} = require('../src/services/music/search');

const stream = (protocol = 'hls', snipped = false) => ({ preset: 'aac_160k', snipped, format: { protocol } });
const track = (title, username, seconds, extra = {}) => ({
  title,
  user: { username },
  duration: seconds * 1000,
  policy: 'MONETIZE',
  playback_count: 1000,
  media: { transcodings: [stream()] },
  ...extra,
});

test('parseLink reconnaît Spotify et SoundCloud, et refuse les autres sites', () => {
  const link = parseLink('https://open.spotify.com/intl-fr/track/4cOdK2wGLETKBW3PvgPWqT?si=abc');
  assert.deepEqual([link.source, link.type, link.id], ['spotify', 'track', '4cOdK2wGLETKBW3PvgPWqT']);
  assert.equal(parseLink('https://on.soundcloud.com/abc').source, 'soundcloud');
  assert.equal(parseLink('pnl au dd'), null);
  assert.equal(parseLink('Artiste: titre'), null);
  assert.throws(() => parseLink('https://www.youtube.com/watch?v=x'), MusicError);
  assert.throws(() => parseLink('https://soundcloud.com.pirate.net/x'), MusicError);
  assert.throws(() => parseLink('https://open.spotify.com/artist/abc'), MusicError);
});

test('cleanTitle retire les ajouts de Spotify, sans vider le titre', () => {
  assert.equal(cleanTitle('Get Lucky (feat. Pharrell Williams)'), 'Get Lucky');
  assert.equal(cleanTitle('Hey Jude - Remastered 2015'), 'Hey Jude');
  assert.equal(cleanTitle('(feat. X)'), '(feat. X)');
});

test('parseSpotifyPage lit un morceau, une playlist, et rejette une page introuvable', () => {
  const page = (pageProps) =>
    `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps } })}</script>`;
  const entity = (data) => page({ state: { data: { entity: data } } });
  assert.deepEqual(
    parseSpotifyPage(entity({ type: 'track', name: 'T', artists: [{ name: 'A' }, { name: 'B' }], duration: 5 })),
    { name: null, requests: [{ title: 'T', artist: 'A, B', durationMs: 5 }] },
  );
  const list = parseSpotifyPage(
    entity({ type: 'playlist', name: 'P', trackList: [{ title: 'T', subtitle: 'A,\u00a0B', duration: 5 }] }),
  );
  assert.deepEqual(list, { name: 'P', requests: [{ title: 'T', artist: 'A, B', durationMs: 5 }] });
  assert.equal(parseSpotifyPage(page({ status: 404 })), null);
  assert.equal(parseSpotifyPage('<html></html>'), null);
});

const pickBest = (tracks, request) => rankTracks(tracks, request)[0] ?? null;

test('rankTracks écarte les morceaux chiffrés, les extraits et les autres versions', () => {
  const request = { title: 'Djadja', artist: 'Aya Nakamura', durationMs: 171_000 };
  const encrypted = track('Djadja', 'Aya Nakamura', 171, { media: { transcodings: [stream('cbc-encrypted-hls')] } });
  const snippet = track('Djadja', 'Aya Nakamura', 30, {
    policy: 'SNIP',
    media: { transcodings: [stream('hls', true)] },
  });
  const slowed = track('Aya Nakamura - Djadja (slowed)', 'x', 171, { playback_count: 9e6 });
  const upload = track('Aya Nakamura - Djadja', 'fan', 171);
  const other = track('Pookie', 'Aya Nakamura', 171);

  assert.equal(pickBest([encrypted, snippet, slowed, other, upload], request), upload);
  assert.equal(pickBest([encrypted, snippet, other], request), null);
  const djMix = track('Aya Nakamura - Djadja (Rx Dj Polo)', 'Dj Polo', 171, { playback_count: 9e6 });
  assert.equal(pickBest([djMix, upload], { title: 'aya nakamura djadja' }), upload);
  // Accélérée sans le dire : seule la durée la trahit
  const faster = track('Aya Nakamura - Djadja', 'autre', 163, { playback_count: 9e6 });
  assert.equal(pickBest([faster, upload], request), upload);
  // Une version demandée explicitement n'est pas pénalisée
  assert.equal(pickBest([upload, slowed], { title: 'aya nakamura djadja slowed' }), slowed);
});

test('le panneau respecte les limites de Discord, vide ou plein', () => {
  const session = { channelId: '1', deafened: false, isPaused: false, current: null, queue: [] };
  const ids = (panel) => panel.components[0].toJSON().components.map((c) => [c.custom_id, Boolean(c.disabled)]);
  assert.deepEqual(ids(buildPanel(session)), [
    ['musique-choisir-all', false],
    ['musique-pause-all', true],
    ['musique-passer-all', true],
    ['musique-melanger-all', true],
    ['musique-stop-all', false],
  ]);
  const long = track('*'.repeat(400), '_'.repeat(200), 200, { permalink_url: 'https://soundcloud.com/a/b' });
  session.current = { track: long, request: { requestedBy: '2' } };
  session.queue = Array.from({ length: 100 }, () => ({ title: '*'.repeat(400), artist: 'x' }));
  const embed = buildPanel(session).embeds[0].toJSON();
  assert.ok(embed.title.length <= 256);
  for (const { value } of embed.fields) assert.ok(value.length <= 1024);
  assert.ok(ids(buildPanel(session)).every(([, disabled]) => !disabled));
});

test("readAudio lit l'en-tête puis les parties, et redemande une adresse expirée", async (t) => {
  const playlist =
    '#EXTM3U\r\n#EXT-X-MAP:URI="init.mp4"\n#EXTINF:10,\na.m4s?k=1\n#EXTINF:10,\nb.m4s?k=1\n#EXT-X-ENDLIST';
  assert.deepEqual(parsePlaylist(playlist, 'https://x.y/z/p.m3u8'), [
    'https://x.y/z/init.mp4',
    'https://x.y/z/a.m4s?k=1',
    'https://x.y/z/b.m4s?k=1',
  ]);

  let asked = 0;
  t.mock.method(global, 'fetch', async (url) => {
    if (url.includes('.m3u8')) return new Response(playlist.replaceAll('k=1', `k=${asked}`));
    if (url.endsWith('b.m4s?k=1')) return new Response('', { status: 403 });
    return new Response(url.split('/').pop());
  });
  const parts = [];
  for await (const part of readAudio(async () => `https://x.y/z/p.m3u8?n=${++asked}`)) parts.push(String(part));
  assert.deepEqual(parts, ['init.mp4', 'a.m4s?k=1', 'b.m4s?k=2']);
});

test('findVersions laisse les albums, playlists et liens SoundCloud être ajoutés directement', async () => {
  assert.equal(await findVersions('https://open.spotify.com/album/4m2880jivSbbyEGAKfITCa', 5), null);
  assert.equal(await findVersions('https://soundcloud.com/a/b', 5), null);
  await assert.rejects(findVersions('https://www.youtube.com/watch?v=x', 5), MusicError);
});

/** Son de synthèse : une note différente toutes les 250 ms. `speed` l'accélère et le rend plus aigu. */
function melody(seconds, { speed = 1, from = 0, seed = 1 } = {}) {
  return Int16Array.from({ length: seconds * 8000 }, (_, i) => {
    const t = from + (i / 8000) * speed;
    const note = (Math.imul(Math.floor(t * 4) + 1, 2654435761 * seed) >>> 8) % 30;
    return 8000 * Math.sin(2 * Math.PI * 200 * 2 ** (note / 12) * t);
  });
}

test("la comparaison reconnaît l'original, mesure une accélération et rejette un autre son", () => {
  const excerpt = melody(20, { from: 15 });
  const original = compare(melody(50), excerpt);
  assert.deepEqual(judge(original), { status: 'original' });
  const faster = judge(compare(melody(50, { speed: 1.06 }), excerpt));
  assert.equal(faster.status, 'altered');
  assert.ok(Math.abs(faster.speed - 1.06) <= 0.011, `vitesse ${faster.speed}`);
  assert.equal(judge(compare(melody(50, { seed: 7 }), excerpt)).status, 'other');
});

test('judge : une ressemblance moyenne ne suffit pas pour « vérifié »', () => {
  assert.equal(judge({ score: 0.48, speed: 1 }).status, 'close');
  assert.equal(judge({ score: 0.57, speed: 1.01 }).status, 'original');
  assert.equal(judge({ score: 0.7, speed: 1.03 }).status, 'altered');
});

test("sans extrait, les versions gardent leur ordre ; sinon l'original passe devant", async () => {
  const unchecked = await verifyVersions([{ id: 1 }, { id: 2 }]);
  assert.deepEqual(
    unchecked.map(({ track: { id } }) => id),
    [1, 2],
  );
  const sorted = sortVersions(
    ['other', 'unknown', 'close', 'altered', 'original'].map((status) => ({ check: { status } })),
  );
  assert.deepEqual(
    sorted.map(({ check }) => check.status),
    ['original', 'altered', 'close', 'unknown', 'other'],
  );
});

test('le silence du début est sauté, pas celui du milieu', async (t) => {
  // WAV : 4 s de silence, 2 s de son, 2 s de silence, 2 s de son
  const pcm = Int16Array.from({ length: 80_000 }, (_, i) => {
    const second = i / 8000;
    return (second >= 4 && second < 6) || second >= 8 ? 8000 * Math.sin(i / 3) : 0;
  });
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.byteLength, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(8000, 24);
  header.writeUInt32LE(16_000, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.byteLength, 40);
  t.mock.method(global, 'fetch', async () => new Response(Buffer.concat([header, Buffer.from(pcm.buffer)])));

  const { output } = openStream(async () => 'https://x.y/son.wav');
  const played = await decodePcm(output, 8000, AbortSignal.timeout(20_000));
  assert.ok(Math.abs(played.length / 8000 - 6) < 0.2, `durée ${played.length / 8000} s`);
});

/** État vocal d'un serveur sans session de musique. */
function botState({ channelId, serverDeaf }, setDeaf) {
  const guild = { id: 'serveur', name: 'Serveur', members: { me: { voice: { setDeaf } } } };
  return { id: 'bot', guild, channelId, serverDeaf, client: { user: { id: 'bot' } } };
}

test("le casque serveur resté d'une musique coupée de force est enlevé au vocal suivant", async () => {
  const setDeaf = mock.fn(async () => {});
  const away = botState({ channelId: null, serverDeaf: true }, setDeaf);
  const joined = botState({ channelId: 'salon', serverDeaf: true }, setDeaf);

  await music.handleVoiceState(away, joined);
  assert.equal(setDeaf.mock.callCount(), 1);
  assert.equal(setDeaf.mock.calls[0].arguments[0], false);

  // Mis en casque par un admin alors qu'il est déjà là : on n'y touche pas
  await music.handleVoiceState(joined, joined);
  assert.equal(setDeaf.mock.callCount(), 1);
});

test("l'invitation du bot donne les permissions de la musique", () => {
  const readme = require('fs').readFileSync(require('path').join(__dirname, '../README.md'), 'utf8');
  const permissions = BigInt(readme.match(/permissions=(\d+)/)[1]);
  for (const name of ['Connect', 'Speak', 'DeafenMembers']) assert.ok(permissions & PermissionFlagsBits[name], name);
});
