const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createJsonStore } = require('../src/utils/jsonStore');

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'jsonstore-test-'));
}

const defaults = () => ({ items: [], name: 'defaut' });

test('save puis load restitue les données, sans fichier temporaire résiduel', () => {
  const dir = makeTempDir();
  const file = path.join(dir, 'data.json');
  const store = createJsonStore(file, defaults);

  store.save({ items: [1, 2], name: 'x' });

  assert.deepEqual(store.load(), { items: [1, 2], name: 'x' });
  assert.deepEqual(fs.readdirSync(dir), ['data.json']);
});

test('fichier absent : retourne les valeurs par défaut', () => {
  const dir = makeTempDir();
  const store = createJsonStore(path.join(dir, 'absent.json'), defaults);

  assert.deepEqual(store.load(), defaults());
});

test('fichier partiel : les champs manquants sont complétés par les valeurs par défaut', () => {
  const dir = makeTempDir();
  const file = path.join(dir, 'data.json');
  fs.writeFileSync(file, JSON.stringify({ name: 'perso' }));

  assert.deepEqual(createJsonStore(file, defaults).load(), { items: [], name: 'perso' });
});

test('fichier illisible : défauts retournés et contenu conservé dans une copie .corrupt', () => {
  const dir = makeTempDir();
  const file = path.join(dir, 'data.json');
  fs.writeFileSync(file, '{ "items": [1, 2, '); // JSON tronqué
  const store = createJsonStore(file, defaults);

  assert.deepEqual(store.load(), defaults());

  const backups = fs.readdirSync(dir).filter((name) => name.includes('.corrupt-'));
  assert.equal(backups.length, 1);
  assert.equal(fs.readFileSync(path.join(dir, backups[0]), 'utf-8'), '{ "items": [1, 2, ');
  assert.equal(fs.existsSync(file), false);
});

test('update : charge, modifie et sauvegarde en une étape', () => {
  const dir = makeTempDir();
  const file = path.join(dir, 'data.json');
  const store = createJsonStore(file, defaults);

  const result = store.update((data) => {
    data.items.push('a');
  });

  assert.deepEqual(result.items, ['a']);
  assert.deepEqual(store.load().items, ['a']);
});

test('écriture qui échoue : le fichier existant reste intact et aucun .tmp ne traîne', () => {
  const dir = makeTempDir();
  const file = path.join(dir, 'data.json');
  const store = createJsonStore(file, defaults);
  store.save({ items: ['important'], name: 'ok' });

  const circular = {};
  circular.self = circular; // JSON.stringify lève une erreur

  assert.throws(() => store.save(circular));
  assert.deepEqual(store.load(), { items: ['important'], name: 'ok' });
  assert.deepEqual(fs.readdirSync(dir), ['data.json']);
});
