const { test } = require('node:test');
const assert = require('node:assert/strict');

// Lu au chargement de config.js
process.env.LOG_CHANNEL_ID = 'salon-env';
const { _setDatabase, closeDatabase } = require('../src/services/database');
const { checkAndAnnounceNouveaute, parseChangelog, parseChangelogContent } = require('../src/services/changelog');
const { MemoryDatabase } = require('../test-helpers/memoryDatabase');

const SAMPLE = `# Changelog — Titre ignoré

Texte d'introduction ignoré.

## 1.8.0 - 2026-07-06 par @iamk7l
- Première nouveauté
- Deuxième nouveauté

## 1.7.0 - 2026-07-05
- Sans auteur

## entrée sans format valide
- ignorée

## 1.6.0 - 2026-07-04 par Aziz
`;

test('parse les versions, dates, auteurs et éléments, de la plus récente à la plus ancienne', () => {
  const entries = parseChangelogContent(SAMPLE);

  assert.deepEqual(entries[0], {
    version: '1.8.0',
    date: '2026-07-06',
    author: '@iamk7l',
    items: ['Première nouveauté', 'Deuxième nouveauté'],
  });
  assert.deepEqual(entries[1], { version: '1.7.0', date: '2026-07-05', author: null, items: ['Sans auteur'] });
});

test('ignore les en-têtes mal formés et accepte une version sans éléments', () => {
  const entries = parseChangelogContent(SAMPLE);

  assert.deepEqual(
    entries.map((e) => e.version),
    ['1.8.0', '1.7.0', '1.6.0'],
  );
  assert.deepEqual(entries[2].items, []);
});

test('lit aussi un fichier avec des fins de ligne Windows', () => {
  assert.deepEqual(parseChangelogContent(SAMPLE.replaceAll('\n', '\r\n')), parseChangelogContent(SAMPLE));
});

test('contenu vide : aucune entrée', () => {
  assert.deepEqual(parseChangelogContent(''), []);
});

test("LOG_CHANNEL_ID passe avant la base ; un échec n'est pas compté comme une annonce", async () => {
  const database = new MemoryDatabase();
  _setDatabase(database);
  await database.setSetting('log', { logChannelId: 'salon-base', lastAnnouncedVersion: '0.0.1' });
  const fetched = [];
  let sent = 0;
  const unknown = { channels: { fetch: async () => Promise.reject(Object.assign(new Error('x'), { code: 10003 })) } };
  const client = { channels: { fetch: async (id) => (fetched.push(id), { send: async () => sent++ }) } };

  try {
    await checkAndAnnounceNouveaute(unknown);
    assert.equal((await database.getSetting('log')).lastAnnouncedVersion, '0.0.1');

    await checkAndAnnounceNouveaute(client);
    await checkAndAnnounceNouveaute(client);
    assert.deepEqual(fetched, ['salon-env']);
    assert.equal(sent, 1);
    assert.deepEqual(await database.getSetting('log'), {
      logChannelId: 'salon-base',
      lastAnnouncedVersion: parseChangelog()[0].version,
    });
  } finally {
    await closeDatabase();
  }
});
