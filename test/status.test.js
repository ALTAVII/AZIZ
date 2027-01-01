const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { ActivityType, Events } = require('discord.js');
const playing = require('../src/services/playing');
const { buildActivity } = require('../src/services/status');
const statusEvents = require('../src/events/status');

afterEach(() => playing.clear());

test('affiche le nombre de serveurs, accordé au singulier et au pluriel', () => {
  assert.equal(buildActivity(1).state, 'Anime 1 serveur');
  assert.equal(buildActivity(12).state, 'Anime 12 serveurs');
  assert.equal(buildActivity(12).type, ActivityType.Custom);
});

test('une partie en cours (/jouer) passe avant le nombre de serveurs', () => {
  playing.set({ userId: '1', username: 'thomas', gameName: 'Valorant', timeoutId: null });
  assert.deepEqual(buildActivity(12), { name: 'Valorant', type: ActivityType.Playing, state: 'Joué par thomas' });
});

test('le statut suit les serveurs rejoints et quittés', () => {
  const sent = [];
  const client = {
    user: { setActivity: (activity) => sent.push(activity.state) },
    guilds: { cache: new Map([['a', {}]]) },
  };
  const emit = (name, arg) => statusEvents.find((event) => event.name === name).execute(arg);

  emit(Events.ClientReady, client);
  client.guilds.cache.set('b', {});
  emit(Events.GuildCreate, { client });
  client.guilds.cache.delete('b');
  emit(Events.GuildDelete, { client });

  assert.deepEqual(sent, ['Anime 1 serveur', 'Anime 2 serveurs', 'Anime 1 serveur']);
});
