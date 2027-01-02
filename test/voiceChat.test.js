const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { WebSocketServer } = require('ws');
const {
  VoiceMixer,
  NoiseFilter,
  SpeakerTracker,
  OutputResampler,
  shout,
  FRAME_BYTES,
} = require('../src/services/voiceChat/audio');
const { GeminiLive } = require('../src/services/voiceChat/geminiLive');
const { buildInstructions, findBrothers } = require('../src/services/voiceChat');
const { ConversationReport, listReports, deleteOldReports } = require('../src/services/voiceChat/report');
const { EventEmitter } = require('node:events');
const { Ears } = require('../src/services/voiceChat/ears');
const {
  WakeGate,
  NameSpotter,
  orderAfterName,
  isHush,
  isHushAndLeave,
  isShout,
} = require('../src/services/voiceChat/wakeGate');
const { Phrases } = require('../src/services/voiceChat/phrases');
const { parseVoiceRequest, wantsReport } = require('../src/events/voiceChat');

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

test('shout monte nettement le son sans jamais saturer', () => {
  const loud = shout(Buffer.from(new Int16Array([0, 1000, -1000, 8000, 32767, -32768]).buffer));
  const [zero, quiet, negative, normal, max, min] = [0, 2, 4, 6, 8, 10].map((offset) => loud.readInt16LE(offset));
  assert.equal(zero, 0);
  assert.ok(quiet > 3900 && negative === -quiet);
  assert.ok(normal > 24_000 && normal < max);
  assert.ok(max <= 32_000 && min >= -32_000);
});

test("isShout reconnaît la demande de crier, pas celle d'arrêter", () => {
  for (const yes of [
    'Aziz, crie',
    'Aziz, crie plus fort !',
    'Aziz, tu peux hurler ?',
    'Crie allez le Raja, Aziz',
    'Aziz tu cries pas assez fort, crie',
  ])
    assert.ok(isShout(yes), yes);
  for (const no of [
    'Aziz, arrête de crier',
    'Aziz, crie pas',
    'Aziz, ne crie plus',
    'Aziz, pourquoi tu cries ?',
    'Aziz, écris un poème',
    'Aziz, parle plus fort',
    'Aziz, crie moins fort',
  ])
    assert.ok(!isShout(no), no);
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
  assert.match(written(), /Lea : et ta femme \?\n.*Ma princesse \(0\.8 s, coupé\)\n$/);

  report.heard('Aziz, raconte', 'Karim');
  report.heard("j'ai un secret", 'Lea');
  report.note('🔎 vérifie');
  report.said("L'autre jour", 500);
  report.heard('Aziz, tais-toi', 'Karim');
  report.flush();
  assert.match(written(), /Karim : Aziz, raconte\n.*Karim : Aziz, tais-toi\n.*🔎 vérifie\n.*L'autre jour/);
  assert.doesNotMatch(written(), /secret/);

  report.heard('Aziz, pars', 'Karim');
  report.event('Départ demandé', true);
  assert.match(written(), /Karim : Aziz, pars\n.*— Départ demandé\n$/);

  deleteOldReports(Date.now() + 6 * 86_400_000, dir);
  assert.equal(listReports('serveur', dir).length, 1);
  deleteOldReports(Date.now() + 9 * 86_400_000, dir);
  assert.equal(listReports('serveur', dir).length, 0);
});

test("WakeGate bloque la voix du bot tant que son nom n'a pas été dit", (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 });
  const log = [];
  let speaking = false;
  const gate = new WakeGate({
    onAudio: (pcm) => log.push(pcm),
    onEnd: () => log.push('fin'),
    onCut: () => log.push('coupé'),
    onBlocked: () => log.push('bloqué'),
    isSpeaking: () => speaking,
  });
  const reply = (name) => (gate.audio(name), gate.end(), gate.end());
  const check = (expected) => {
    t.mock.timers.tick(20_000);
    assert.deepEqual(log.splice(0), expected);
  };

  gate.grant();
  reply('salut');
  check(['salut', 'fin']);

  gate.heard("j'en peux plus de lui, et d'Aziza");
  reply('a');
  check(['bloqué']);

  gate.heard('Ça va, Az');
  gate.heard('iz ?');
  reply('b');
  // La suite sans son nom est bloquée
  gate.heard('Et ta femme ?');
  reply('c');
  check(['b', 'fin', 'bloqué']);

  // La transcription arrive pendant, puis juste après la réponse
  gate.audio('d1');
  gate.heard('Aziz, tu dors ?');
  gate.audio('d2');
  gate.end();
  check(['d1', 'd2', 'fin']);
  reply('e');
  t.mock.timers.tick(1_000);
  gate.heard('Aziz ?');
  check(['e', 'fin']);

  // « Aziz » tout seul, puis une seule phrase sans son nom
  gate.heard('Aziz.');
  reply('oui ?');
  t.mock.timers.tick(4_000);
  gate.heard('Il fait quel temps ?');
  reply('beau');
  gate.heard('Merci');
  reply('de rien');
  check(['oui ?', 'fin', 'beau', 'fin', 'bloqué']);

  // On l'appelle pendant qu'il parle : il se tait et la suite de sa phrase est jetée
  gate.heard('Aziz, raconte');
  gate.audio('f1');
  speaking = true;
  t.mock.timers.tick(5_000);
  gate.heard('haha trop drôle');
  gate.audio('f2');
  gate.heard('Aziz, tais-toi');
  gate.audio('f3');
  gate.end();
  // Après « tais-toi », même une réponse immédiate de Gemini ne passe pas
  reply('ok je me tais');
  check(['f1', 'f2', 'coupé', 'bloqué']);

  // Le nom et l'ordre arrivent en deux morceaux, alors que Gemini a déjà tout généré
  speaking = false;
  gate.heard('Aziz, raconte');
  reply('g');
  speaking = true;
  t.mock.timers.tick(5_000);
  gate.heard('Aziz,');
  gate.heard(' tais-toi.');
  reply("d'accord");
  check(['g', 'fin', 'coupé', 'coupé', 'bloqué']);

  // Plusieurs appels dans le même morceau : c'est le dernier ordre qui compte
  speaking = false;
  for (const order of ["Aziz, Aziz. C'est nul. Aziz, tais-toi.", 'Aziz, Aziz, ferme ta gueule.']) {
    gate.heard(order);
    reply('non');
    check(['bloqué']);
  }

  // Parler pendant la réponse ne coupe pas ce qui est déjà reçu
  speaking = false;
  gate.heard('Aziz, chante');
  gate.audio('h');
  gate.end();
  speaking = true;
  gate.heard('il est marrant');
  check(['h', 'fin']);
});

test("le rapport oublie ce qui s'est dit avant l'appel, même par la même personne", (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rapports-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const report = new ConversationReport('serveur', dir);

  report.heard("j'en peux plus de lui", 'Karim');
  report.said('Je reste dans mon coin', 500);
  report.replyDone();
  t.mock.timers.tick(2_000);
  report.replyBlocked();
  report.heard('un autre secret', 'Karim');
  t.mock.timers.tick(4_000);
  report.heard('Ça va, Aziz ?', 'Karim');
  report.said('Hamdoullah', 800);
  report.replyDone();
  t.mock.timers.tick(3_000);

  const written = fs.readFileSync(listReports('serveur', dir)[0], 'utf8');
  assert.match(written, /bloquée.*\n.*Karim : Ça va, Aziz \?\n.*Aziz : Hamdoullah \(0\.8 s\)\n$/);
  assert.doesNotMatch(written, /peux plus|secret|mon coin/);
});

test('NoiseFilter retient les bruits brefs seulement pendant que le bot parle', () => {
  const filter = new NoiseFilter();
  const push = (count, speaking) => Array.from({ length: count }, () => filter.push('x', speaking).length);
  const silence = () => Array.from({ length: 15 }, () => filter.push(null, true));

  assert.deepEqual(push(2, false), [1, 1]);
  silence();
  assert.deepEqual(push(5, true), [0, 0, 0, 0, 0]);
  silence();
  // Une vraie phrase passe en entier, début compris
  assert.deepEqual(push(12, true), [0, 0, 0, 0, 0, 0, 0, 0, 0, 10, 1, 1]);
});

test('chaque discussion a son propre rapport, même le même jour', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.UTC(2026, 11, 31, 4, 6, 41) });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rapports-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const first = new ConversationReport('serveur', dir);
  first.event('premier');
  t.mock.timers.tick(60_000);
  new ConversationReport('serveur', dir).event('second');
  first.event('suite');

  const files = listReports('serveur', dir);
  assert.deepEqual(
    files.map((file) => path.basename(file)),
    ['2026-12-31_05h06m41.txt', '2026-12-31_05h07m41.txt'],
  );
  assert.match(fs.readFileSync(files[0], 'utf8'), /premier\n.*suite\n$/);
  assert.doesNotMatch(fs.readFileSync(files[1], 'utf8'), /premier|suite/);
});

test('SpeakerTracker ne prend pas un micro resté ouvert pour la personne qui parle', () => {
  const speakers = new SpeakerTracker();
  let now = 0;
  const levels = new Map([
    ['alta', 80],
    ['thomas', 1500],
  ]);
  for (let i = 0; i < 30; i++) speakers.add(['alta'], (now += 40), levels);
  for (let i = 0; i < 20; i++) speakers.add(['thomas', 'alta'], (now += 40), levels);
  assert.equal(speakers.main(10), 'thomas');
  // Un choc bref et fort ne suffit pas
  for (let i = 0; i < 3; i++) speakers.add(['alta'], (now += 40), new Map([['alta', 20000]]));
  assert.equal(speakers.main(), 'thomas');
});

test('Ears écoute chaque personne à part et dit qui a prononcé son nom', async () => {
  const clients = [];
  const ears = new Ears(() => {
    const client = Object.assign(new EventEmitter(), {
      isOpen: false,
      sent: 0,
      connect: async () => (client.isOpen = true),
      sendAudio: () => client.sent++,
      endAudio() {},
      close: () => (client.isOpen = false),
    });
    clients.push(client);
    return client;
  });
  const heard = [];
  ears.on('text', ({ userId, isNew }) => isNew && heard.push(userId));

  ears.hear(
    new Map([
      ['alta', pcm(1, 1)],
      ['kykzer', pcm(1, 1)],
    ]),
    0,
  );
  await new Promise(setImmediate);
  // La voix dite pendant la connexion n'est pas perdue
  assert.deepEqual(
    clients.map(({ sent }) => sent),
    [1, 1],
  );
  clients[0].emit('interim', 'Aziz, ça va');
  clients[1].emit('interim', 'je code un mod');
  assert.deepEqual(heard, ['alta']);

  // Nouvelle phrase : son nom compte de nouveau, même sans la fin de la précédente
  ears.hear(new Map(), 700);
  ears.hear(new Map([['alta', pcm(1, 1)]]), 800);
  clients[0].emit('interim', 'Aziz, tais-toi');
  assert.deepEqual(heard, ['alta', 'alta']);

  // Une oreille refusée par Google n'est pas retentée tout de suite
  clients[1].emit('closed');
  assert.equal(ears.covers(['alta']), true);
  assert.equal(ears.covers(['kykzer']), false);
  ears.close();
  assert.equal(clients[0].isOpen, false);
});

test("WakeGate accepte l'appel entendu par une oreille et jette une réponse d'avant l'appel", () => {
  const played = [];
  const gate = new WakeGate({
    onAudio: (pcm) => played.push(String(pcm)),
    onEnd() {},
    onCut() {},
    onBlocked() {},
    isSpeaking: () => false,
    hasEars: () => true,
  });

  // Gemini a mal transcrit le nom : la réponse retenue passe grâce à l'oreille
  const before = Date.now() - 1000;
  gate.audio('question');
  gate.called(before);
  gate.end();
  assert.deepEqual(played, ['question']);

  // Réponse à du bavardage, puis appel : seule la réponse à l'appel est jouée
  for (const finished of [true, false]) {
    played.length = 0;
    gate.audio('bavardage');
    if (finished) gate.end();
    gate.called(Date.now() + 1);
    gate.end();
    gate.audio('Oui ?');
    gate.end();
    assert.deepEqual(played, ['Oui ?']);
  }

  // Son nom répété tout seul : la phrase suivante n'a pas besoin du nom
  gate.heard('Aziz, Aziz, Aziz.');
  gate.audio('Oui ?');
  gate.end();
  gate.audio('suite');
  gate.end();
  assert.deepEqual(played, ['Oui ?', 'Oui ?', 'suite']);
  gate.close();
});

test('le rapport oublie une réponse jamais jouée', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rapports-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const report = new ConversationReport('serveur', dir);
  report.said('bavardage', 500);
  report.replyStale();
  report.heard('Aziz ?', 'Lea');
  report.said('Oui ?', 500);
  report.flush();
  const content = fs.readFileSync(listReports('serveur', dir)[0], 'utf8');
  assert.match(content, /Aziz : Oui \?/);
  assert.doesNotMatch(content, /bavardage/);
});

test('la recherche Google est déclarée avec les actions, et signalée quand elle sert', async () => {
  const server = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await once(server, 'listening');
  const setups = [];
  server.on('connection', (socket) =>
    socket.on('message', (data) => {
      setups.push(JSON.parse(data).setup);
      socket.send(JSON.stringify({ setupComplete: {} }));
      socket.send(JSON.stringify({ serverContent: { groundingMetadata: { webSearchQueries: ['YourHost avis'] } } }));
    }),
  );
  const options = { apiKey: 'x', model: 'm', voice: 'v', instructions: 'i', tools: [{ name: 'action' }] };
  const endpoint = `ws://127.0.0.1:${server.address().port}`;
  const client = new GeminiLive({ ...options, search: true, endpoint });
  const searched = once(client, 'searched');
  await client.connect();
  assert.deepEqual((await searched)[0], ['YourHost avis']);
  assert.deepEqual(setups[0].tools, [{ functionDeclarations: [{ name: 'action' }] }, { googleSearch: {} }]);

  const without = new GeminiLive({ ...options, endpoint });
  await without.connect();
  assert.deepEqual(setups[1].tools, [{ functionDeclarations: [{ name: 'action' }] }]);
  client.close();
  without.close();
  server.close();
});

test('le rapport ne se fait que si on le demande en faisant venir le bot', () => {
  for (const text of ['viens --rapport', 'viens -- rapport', 'VIENS —Rapport', 'viens – rapport', 'viens rapport']) {
    assert.equal(wantsReport(`<@111> ${text}`), true, text);
    assert.equal(parse(`<@111> ${text}`), 'join', text);
  }
  for (const text of ['viens', 'viens stp', 'viens voir le rapport', 'viens --rapporteur', 'rapport']) {
    assert.equal(wantsReport(`<@111> ${text}`), false, text);
  }
});

test('« tais-toi » est reconnu avec son nom avant ou après', () => {
  for (const text of [
    'Aziz, tais-toi',
    'Ferme ta gueule, Aziz.',
    'bon tais-toi Aziz',
    "Ouais, c'est bon, ferme ta gueule Aziz",
  ]) {
    assert.equal(isHush(text), true, text);
  }
  for (const text of [
    'Ferme ta gueule',
    'Ferme ta gueule Aziz, sale con',
    'ta gueule Aziza',
    'Aziz, il a dit tais-toi',
  ]) {
    assert.equal(isHush(text), false, text);
  }
});

test('Phrases garde le début de la phrase de chacun, sans mélanger ni répéter', () => {
  const phrases = new Phrases();
  const frame = (value) => Buffer.alloc(FRAME_BYTES, value);
  let now = 100_000;
  const say = (voices) => phrases.push(new Map(voices), (now += 40));
  say([
    ['alta', frame(1)],
    ['theo', frame(9)],
  ]);
  say([]);
  say([['alta', frame(2)]]);
  assert.deepEqual(
    phrases.take('alta', now).map((f) => f[0]),
    [1, 0, 2],
  );
  assert.equal(phrases.has('alta'), false);
  assert.equal(phrases.has('theo'), true);

  // Une vieille phrase de la même personne n'est pas transmise avec la nouvelle
  now += 10_000;
  say([['theo', frame(8)]]);
  now += 5_000;
  say([['theo', frame(7)]]);
  assert.deepEqual(
    phrases.take('theo', now).map((f) => f[0]),
    [7],
  );

  // Une fois qu'elle l'a appelé, tout ce qu'elle dit est gardé, mais pas son bavardage d'avant
  say([['theo', frame(4)]]);
  now += 5_000;
  say([['theo', frame(5)]]);
  phrases.keep('theo', now);
  now += 5_000;
  say([['theo', frame(6)]]);
  assert.deepEqual(
    phrases.take('theo', now).map((f) => f[0]),
    [5, 6],
  );
});

test('« ferme ta gueule et casse-toi » est un ordre de partir', () => {
  for (const text of ['Bon Aziz, ferme ta gueule et casse-toi.', 'Aziz tais-toi, dégage', 'Aziz, ta gueule et va-t’en'])
    assert.equal(isHushAndLeave(text), true, text);
  for (const text of [
    'Aziz, tais-toi',
    'Aziz, tais-toi et reste',
    'Aziz, casse-toi',
    'tais-toi et pars',
    'Aziz, tais-toi et partage',
  ])
    assert.equal(isHushAndLeave(text), false, text);
});

test('le patron est présenté dans les consignes, seulement sur son serveur', () => {
  const rules = buildInstructions('Aziz', [], { id: '1', displayName: 'Thomas' });
  assert.match(rules, /Ton patron.*« Thomas »/);
  assert.doesNotMatch(buildInstructions('Aziz'), /Ton patron/);
});

test('les consignes prévoient de chuchoter, de crier, de rigoler et de reprendre sa voix', () => {
  const rules = buildInstructions('Aziz');
  assert.match(rules, /chuchote pour de vrai/);
  assert.match(rules, /parle normalement/);
  assert.match(rules, /crie pour de vrai/);
  assert.match(rules, /rigole pour de vrai, avec ta voix, sans qu'on te le demande/);
  assert.doesNotMatch(rules, /king nawfel/i);
});

test("les sujets d'Aziz changent d'une discussion à l'autre, sans doublon", () => {
  const topics = () =>
    buildInstructions('Aziz')
      .match(/Tes sujets du jour.*? : (.*?)\. Chaque sujet/)[1]
      .split(' ; ');
  const talks = Array.from({ length: 20 }, topics);
  for (const talk of talks) assert.equal(new Set(talk).size, 6);
  assert.ok(new Set(talks.map(String)).size > 1);
});

test('orderAfterName donne la suite du dernier appel', () => {
  assert.equal(orderAfterName('oh là là'), null);
  assert.equal(orderAfterName('Aziz, Aziz, tais-toi'), ', tais-toi');
});

test('SpeakerTracker ignore un bref bruit de micro et suit le changement de personne', () => {
  const speakers = new SpeakerTracker();
  let now = 0;
  const talk = (id, frames) => {
    for (let i = 0; i < frames; i++) speakers.add([id], (now += 40));
  };
  assert.equal(speakers.main(), null);
  talk('alta', 40);
  talk('kykzer', 3);
  assert.equal(speakers.main(), 'alta');
  talk('kykzer', 30);
  assert.equal(speakers.main(10), 'kykzer');
  now += 5_000;
  talk('alta', 3);
  assert.equal(speakers.main(), 'alta');
  assert.equal(speakers.main(10), null);
});

test('WakeGate : appelé pendant sa réponse, le bot se tait puis répond', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 });
  const log = [];
  let speaking = true;
  const gate = new WakeGate({
    onAudio: (pcm) => log.push(pcm),
    onEnd: () => log.push('fin'),
    onCut: () => log.push('coupé'),
    onBlocked: () => log.push('bloqué'),
    isSpeaking: () => speaking,
    hasEars: () => true,
  });
  gate.grant();
  gate.audio('histoire');
  // La fin de la question, transcrite en retard, ne coupe pas la réponse
  t.mock.timers.tick(3_000);
  gate.heard('raconte, Aziz');
  assert.deepEqual(log, ['histoire']);
  assert.equal(gate.calledWhileSpeaking(), true);
  assert.equal(gate.isMuted, true);
  speaking = false;
  assert.equal(gate.calledWhileSpeaking(), false);
  gate.audio('suite jetée');
  gate.end();
  gate.heard('Aziz, quelle heure est-il ?');
  gate.audio('midi');
  gate.end();
  assert.deepEqual(log, ['histoire', 'coupé', 'midi', 'fin']);
});

test("NameSpotter ne compte pas deux fois le même appel d'une phrase en cours", () => {
  const spotter = new NameSpotter();
  assert.equal(spotter.spot('Azi', false), false);
  assert.equal(spotter.spot('Aziz, tais', false), true);
  assert.equal(spotter.spot('Aziz, tais-toi. OK super', false), false);
  assert.equal(spotter.spot('Aziz, tais-toi. OK super, Aziz', false), true);
  assert.equal(spotter.spot('Aziz, tais-toi. OK super, Aziz.', true), false);
  assert.equal(spotter.spot('Aziz ?', true), true);
});

test('les pseudos sont colorés dans la console, pas dans le fichier', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rapports-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const noColor = process.env.NO_COLOR;
  delete process.env.NO_COLOR;
  t.after(() => noColor !== undefined && (process.env.NO_COLOR = noColor));
  const print = t.mock.method(console, 'info', () => {});

  const report = new ConversationReport('serveur', dir);
  for (const name of ['Karim', 'Lea', 'Karim']) {
    report.heard('Aziz ?', name);
    report.said('Oui', 500);
    report.flush();
  }

  // Découpe « ESC[1;96mKarimESC[0m : … »
  const colors = print.mock.calls.map(({ arguments: args }) => {
    const [, start] = args[1].split('\x1b[');
    return start.slice('1;'.length).split('m', 1).concat(start.slice('1;96m'.length));
  });
  assert.deepEqual(colors, [
    ['96', 'Karim'],
    ['92', 'Aziz'],
    ['95', 'Lea'],
    ['92', 'Aziz'],
    ['96', 'Karim'],
    ['92', 'Aziz'],
  ]);
  assert.ok(!fs.readFileSync(listReports('serveur', dir)[0], 'utf8').includes('\x1b'));
});
