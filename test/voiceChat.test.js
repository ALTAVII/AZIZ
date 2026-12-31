const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { WebSocketServer } = require('ws');
const { VoiceMixer, OutputResampler, FRAME_BYTES } = require('../src/services/voiceChat/audio');
const { GeminiLive } = require('../src/services/voiceChat/geminiLive');
const { buildInstructions, findBrothers } = require('../src/services/voiceChat');
const { ConversationReport, listReports, deleteOldReports } = require('../src/services/voiceChat/report');
const { parseVoiceRequest } = require('../src/events/voiceChat');

const BOT = '111';
const ROLE = '222';
const parse = (content) => parseVoiceRequest(content, [BOT, ROLE]);

/** Trames remplies d'une valeur constante */
function pcm(value, frames) {
  const buffer = Buffer.alloc(FRAME_BYTES * frames);
  for (let i = 0; i < buffer.length; i += 2) buffer.writeInt16LE(value, i);
  return buffer;
}

test('parseVoiceRequest reconnaît le ping suivi du mot-clé', () => {
  assert.equal(parse('<@111> viens'), 'join');
  assert.equal(parse('<@!111> VIENS !'), 'join');
  assert.equal(parse('<@&222> viens stp'), 'join');
  assert.equal(parse('viens <@111>'), 'join');
  assert.equal(parse('<@111> pars'), 'leave');
});

test('parseVoiceRequest ignore le reste', () => {
  assert.equal(parse('viens'), null);
  assert.equal(parse('<@999> viens'), null);
  assert.equal(parse("<@111> d'où tu viens ?"), null);
  assert.equal(parse('<@111>'), null);
  assert.equal(parse('<@111> constructor'), null);
});

test('VoiceMixer additionne les voix, sature sans déborder et se vide', () => {
  const mixer = new VoiceMixer();
  assert.equal(mixer.nextFrame(), null);

  mixer.push('a', pcm(1000, 2));
  mixer.push('b', pcm(-300, 2));
  assert.equal(mixer.nextFrame().readInt16LE(0), 700);
  mixer.nextFrame();
  assert.equal(mixer.nextFrame(), null);

  mixer.push('a', pcm(30000, 2));
  mixer.push('b', pcm(30000, 2));
  assert.equal(mixer.nextFrame().readInt16LE(0), 32767);
});

test('VoiceMixer finit par jouer un son plus court que la mise en tampon', () => {
  const mixer = new VoiceMixer();
  mixer.push('a', pcm(500, 1).subarray(0, 640));
  const frames = [mixer.nextFrame(), mixer.nextFrame(), mixer.nextFrame()];
  const frame = frames.find(Boolean);
  assert.equal(frame.length, FRAME_BYTES);
  assert.equal(frame.readInt16LE(0), 500);
  assert.equal(frame.readInt16LE(640), 0);
});

test('OutputResampler passe de 24 kHz mono à 48 kHz stéréo sans saut entre deux morceaux', () => {
  const resampler = new OutputResampler();
  const first = resampler.convert(Buffer.from(new Int16Array([100, 200]).buffer));
  assert.equal(first.length, 16);
  assert.deepEqual(
    [0, 4, 8, 12].map((offset) => first.readInt16LE(offset)),
    [50, 100, 150, 200],
  );
  const second = resampler.convert(Buffer.from(new Int16Array([400]).buffer));
  assert.equal(second.readInt16LE(0), 300);
  assert.equal(second.readInt16LE(2), 300);
});

/** Faux serveur Gemini : `onMessage(socket, message, numéroDeConnexion)` */
async function fakeGemini(t, onMessage) {
  const server = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await once(server, 'listening');
  let connections = 0;
  server.on('connection', (socket) => {
    const number = ++connections;
    socket.on('message', (data) => onMessage(socket, JSON.parse(data), number));
  });
  const client = new GeminiLive({
    apiKey: 'cle-de-test',
    model: 'modele',
    voice: 'Voix',
    instructions: 'Sois sympa',
    endpoint: `ws://127.0.0.1:${server.address().port}`,
    retryDelayMs: 1,
  });
  t.after(() => {
    client.close();
    for (const socket of server.clients) socket.terminate();
    server.close();
  });
  return client;
}

// Gemini envoie ses messages JSON dans des trames binaires
const send = (socket, message) => socket.send(Buffer.from(JSON.stringify(message)));

test('GeminiLive configure la session, envoie la voix et reçoit la réponse', async (t) => {
  const received = [];
  const client = await fakeGemini(t, (socket, message) => {
    received.push(message);
    if (message.setup) send(socket, { setupComplete: {} });
    if (message.realtimeInput?.audio) {
      const data = Buffer.from([1, 2, 3, 4]).toString('base64');
      send(socket, { serverContent: { modelTurn: { parts: [{ inlineData: { data } }] } } });
      send(socket, { serverContent: { turnComplete: true } });
    }
  });

  await client.connect();
  const audio = once(client, 'audio');
  const turnComplete = once(client, 'turnComplete');
  client.sendAudio(Buffer.from([5, 6]));

  assert.deepEqual([...(await audio)[0]], [1, 2, 3, 4]);
  await turnComplete;
  assert.equal(received[0].setup.model, 'models/modele');
  assert.equal(received[0].setup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, 'Voix');
  assert.deepEqual(received[1].realtimeInput.audio, { data: 'BQY=', mimeType: 'audio/pcm;rate=16000' });
});

test('GeminiLive reprend la même conversation quand Google annonce une coupure', async (t) => {
  let resumed;
  const reconnected = new Promise((resolve) => (resumed = resolve));
  const client = await fakeGemini(t, (socket, message, number) => {
    if (!message.setup) return;
    send(socket, { setupComplete: {} });
    if (number === 1) {
      send(socket, { sessionResumptionUpdate: { resumable: true, newHandle: 'jeton' } });
      setTimeout(() => send(socket, { goAway: { timeLeft: '5s' } }), 50);
    } else {
      resumed(message.setup.sessionResumption);
    }
  });

  await client.connect();
  assert.deepEqual(await reconnected, { handle: 'jeton' });
});

test('GeminiLive rejette si Gemini refuse la session, et abandonne après plusieurs coupures', async (t) => {
  const refused = await fakeGemini(t, (socket) => socket.close(1007, 'API key not valid'));
  await assert.rejects(refused.connect(), /1007.*API key not valid/);

  const unstable = await fakeGemini(t, (socket, message, number) => {
    if (number > 1) return socket.close(1011, 'panne');
    send(socket, { setupComplete: {} });
    setTimeout(() => socket.close(1011, 'panne'), 50);
  });
  await unstable.connect();
  await once(unstable, 'closed');
});

test('les frères du bot sont nommés dans ses consignes, et un absent du serveur est ignoré', async () => {
  const [known] = require('../src/config').BROTHER_IDS;
  const guild = {
    members: {
      fetch: async (id) => {
        if (id !== known) throw new Error('Unknown Member');
        return { id, displayName: '𝓚𝓪𝓻𝓲𝓶', voice: { channelId: 'salon' } };
      },
    },
  };
  const brothers = await findBrothers(guild, 'salon');
  assert.deepEqual(brothers, [{ name: 'Karim', present: true }]);
  assert.match(buildInstructions('Aziz', brothers), /frérots.*« Karim » \(déjà dans le salon\)/);
  assert.doesNotMatch(buildInstructions('Aziz', []), /frérots/);
});

test('VoiceMixer indique qui parle dans la dernière trame', () => {
  const mixer = new VoiceMixer();
  mixer.push('a', pcm(100, 3));
  mixer.nextFrame();
  assert.deepEqual(mixer.speakers, ['a']);
  mixer.push('b', pcm(100, 3));
  mixer.nextFrame();
  assert.deepEqual(mixer.speakers, ['a', 'b']);
});

test('GeminiLive ajoute du contexte sans demander de réponse', async (t) => {
  let gotContext;
  const context = new Promise((resolve) => (gotContext = resolve));
  const client = await fakeGemini(t, (socket, message) => {
    if (message.setup) send(socket, { setupComplete: {} });
    if (message.clientContent) gotContext(message.clientContent);
  });
  await client.connect();
  client.sendContext('Karim parle');
  assert.deepEqual(await context, {
    turns: [{ role: 'user', parts: [{ text: 'Karim parle' }] }],
    turnComplete: false,
  });
});

test('le rapport garde seulement ce qui concerne le bot', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rapports-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const report = new ConversationReport('serveur', dir);
  const written = () =>
    listReports('serveur', dir)
      .map((file) => fs.readFileSync(file, 'utf8'))
      .join('');

  report.heard("j'ai un secret, et Aziza aussi", 'Lea');
  report.flush();
  assert.equal(written(), '');

  report.heard('on mange quoi ce soir', 'Lea');
  report.heard('Aziz, ', 'Karim');
  report.heard('ça va ?', 'Karim');
  report.said('Wallah ', 1500);
  report.said('ça va khouya !', 1900);
  report.replyDone();
  report.flush();
  assert.match(written(), /Karim : Aziz, ça va \?\n.*Aziz : Wallah ça va khouya ! \(1\.5 s\)\n$/);
  assert.doesNotMatch(written(), /mange|secret|⚠️/);

  report.heard('Aziz tu dors ?', 'Lea');
  report.flush();
  assert.match(written(), /Lea : Aziz tu dors \?\n.*pas de réponse\n$/);

  report.heard('et ta femme ?', 'Lea');
  report.said('Ma princesse', 800);
  report.replyCut();
  assert.match(written(), /répond sans avoir entendu son nom\n.*Ma princesse \(0\.8 s, coupé\)\n$/);

  report.heard('Aziz, pars', 'Karim');
  report.event('Départ demandé', true);
  assert.match(written(), /Karim : Aziz, pars\n.*— Départ demandé\n$/);

  deleteOldReports(Date.now() + 6 * 86_400_000, dir);
  assert.equal(listReports('serveur', dir).length, 1);
  deleteOldReports(Date.now() + 9 * 86_400_000, dir);
  assert.equal(listReports('serveur', dir).length, 0);
});
