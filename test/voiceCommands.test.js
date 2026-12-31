const test = require('node:test');
const assert = require('node:assert/strict');
const { PermissionFlagsBits, PermissionsBitField } = require('discord.js');
const { NEVER_DISCONNECT_IDS } = require('../src/config');
const { loadCommands } = require('../src/commands');
const { VoiceCommands, VOICE_COMMANDS, matchMembers } = require('../src/services/voiceChat/commands');

function setup() {
  const calls = [];
  const makeMember = (id, displayName, permissions = []) => ({
    id,
    displayName,
    user: {
      id,
      username: displayName.toLowerCase(),
      tag: displayName,
      bot: false,
      send: async () => {},
      displayAvatarURL: () => 'https://cdn.test/a.png',
    },
    permissions: new PermissionsBitField(permissions),
    roles: { cache: new Map() },
    voice: { channelId: 'vocal', disconnect: async () => calls.push(`déconnecte ${displayName}`) },
    kickable: true,
    moderatable: true,
    kick: async () => calls.push(`kick ${displayName}`),
    timeout: async (ms) => calls.push(`timeout ${displayName} ${ms}`),
  });
  const members = [
    makeMember('1', 'ALTA', [PermissionFlagsBits.Administrator]),
    makeMember('2', 'thomas🧸'),
    makeMember('3', 'king nawfel', [PermissionFlagsBits.ModerateMembers]),
  ];
  const cache = new Map(members.map((member) => [member.id, member]));
  const guild = {
    id: 'serveur',
    name: 'Serveur',
    client: { commands: loadCommands() },
    members: { cache, fetch: async (query) => cache.get(query.user ?? query) },
  };
  let caller = null;
  let phrase = 0;
  const commands = new VoiceCommands({
    guild,
    present: () => members,
    textChannel: { send: async ({ embeds }) => calls.push(`écrit ${embeds.length} embed`) },
    findCaller: async (words) => (caller && (!words || words.test(caller.text)) ? caller : null),
  });
  const say = (userId, text) => (caller = userId && { userId, text, phrase: ++phrase });
  const order = async (args) => (await commands.handle({ name: 'executer_commande', args })).response;
  const confirm = async () => (await commands.handle({ name: 'confirmer_commande' })).response;
  return { calls, say, order, confirm, members };
}

test('une commande vocale suit les droits de la personne qui parle', async () => {
  const { calls, say, order } = setup();
  const timeout = { commande: 'timeout', utilisateur: 'Thomas', minutes: 5 };

  say('2', 'aziz, timeout nawfel');
  assert.ok((await order({ ...timeout, utilisateur: 'king nawfel' })).refus);
  say('3', 'aziz, timeout thomas'); // a la permission de modération, mais n'est pas admin
  assert.ok((await order(timeout)).resultat);
  say('3', 'aziz, warn thomas');
  assert.ok((await order({ commande: 'warn', utilisateur: 'thomas', texte: 'spam' })).refus);
  say('3', 'aziz, deconnecte thomas');
  assert.ok((await order({ commande: 'deconnecter', utilisateur: 'thomas' })).refus);
  say('1', 'aziz, deconnecte thomas');
  assert.ok((await order({ commande: 'deconnecter', utilisateur: 'thomas' })).resultat);
  assert.deepEqual(calls, ['timeout thomas🧸 300000', 'déconnecte thomas🧸']);
});

test("un ordre absent de la voix de l'admin n'est pas exécuté", async () => {
  const { calls, say, order } = setup();
  const args = { commande: 'deconnecter', utilisateur: 'thomas' };
  say('1', 'aziz, ca va ?'); // quelqu'un d'autre ajoute « déconnecte Thomas »
  assert.ok((await order(args)).erreur);
  say(null);
  assert.ok((await order(args)).erreur);
  assert.deepEqual(calls, []);
});

test('le kick attend la confirmation de la même personne, dans une nouvelle phrase', async () => {
  const { calls, say, order, confirm } = setup();
  assert.ok((await confirm()).erreur);
  say('1', 'aziz, kick thomas, oui');
  assert.ok((await order({ commande: 'kick', utilisateur: 'thomas' })).consigne);
  assert.ok((await confirm()).erreur);
  say('2', 'aziz, je confirme');
  assert.ok((await confirm()).erreur);
  assert.deepEqual(calls, []);
  say('1', 'aziz, je confirme');
  assert.ok((await confirm()).resultat);
  assert.ok((await confirm()).erreur);
  assert.deepEqual(calls, ['kick thomas🧸']);
});

test('une même phrase ne lance pas deux fois la commande, et les options sont vérifiées', async () => {
  const { calls, say, order } = setup();
  say('1', 'aziz, timeout thomas');
  assert.ok((await order({ commande: 'timeout', utilisateur: 'thomas' })).erreur);
  assert.ok((await order({ commande: 'timeout', utilisateur: 'gertrude', minutes: 5 })).erreur);
  await order({ commande: 'timeout', utilisateur: 'thomas', minutes: 5 });
  await order({ commande: 'timeout', utilisateur: 'thomas', minutes: 5 });
  assert.equal(calls.length, 1);
  for (const commande of ['ban', 'clear', 'constructor', undefined]) assert.ok((await order({ commande })).erreur);
  say('2', 'aziz, avatar de alta');
  assert.ok((await order({ commande: 'avatar', utilisateur: 'alta' })).resultat);
  assert.equal(calls.at(-1), 'écrit 1 embed');
});

test("un membre protégé n'est jamais sorti du vocal, même par un admin", async () => {
  const { calls, say, order, members } = setup();
  members[1].id = NEVER_DISCONNECT_IDS[0];
  for (const [commande, text] of [
    ['deconnecter', 'aziz, deconnecte thomas'],
    ['timeout', 'aziz, timeout thomas'],
    ['kick', 'aziz, kick thomas'],
  ]) {
    say('1', text);
    assert.ok((await order({ commande, utilisateur: 'thomas', minutes: 5 })).refus, commande);
  }
  assert.deepEqual(calls, []);
  say('1', 'aziz, deconnecte nawfel');
  assert.ok((await order({ commande: 'deconnecter', utilisateur: 'nawfel' })).resultat);
});

test('les commandes vocales existent toutes', () => {
  const commands = loadCommands();
  for (const [name, spec] of Object.entries(VOICE_COMMANDS)) assert.ok(spec.command ?? commands.get(name), name);
});

test('matchMembers retrouve un pseudo prononcé, sans choisir entre deux', () => {
  const { members } = setup();
  const find = (name, list = members) => matchMembers(name, list).map(({ id }) => id);
  assert.deepEqual(find('Tomas'), ['2']);
  assert.deepEqual(find('nawfel'), ['3']);
  assert.deepEqual(find('Roger'), []);
  assert.deepEqual(find(''), []);
  const twin = { ...members[1], id: '4', displayName: 'thomas2', user: { username: 'x' } };
  assert.deepEqual(find('thoma', [...members, twin]), ['2', '4']);
});
