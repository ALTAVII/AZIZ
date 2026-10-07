const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseChangelogContent } = require('../src/services/changelog');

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

test('contenu vide : aucune entrée', () => {
  assert.deepEqual(parseChangelogContent(''), []);
});
