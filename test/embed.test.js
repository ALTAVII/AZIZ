const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseColor } = require('../src/commands/utility/embed');

const DEFAULT_COLOR = 0x5865f2;

test('couleur hexadécimale valide', () => {
  assert.equal(parseColor('#FF0000'), 0xff0000);
  assert.equal(parseColor('#00ff7f'), 0x00ff7f);
});

test('nom de couleur français, insensible à la casse', () => {
  assert.equal(parseColor('rouge'), 0xff0000);
  assert.equal(parseColor('BLEU'), 0x0000ff);
});

test('valeur absente ou invalide : couleur par défaut (la commande ne doit pas échouer)', () => {
  assert.equal(parseColor(null), DEFAULT_COLOR);
  assert.equal(parseColor('#zzz'), DEFAULT_COLOR);
  assert.equal(parseColor('#12345'), DEFAULT_COLOR);
  assert.equal(parseColor('inconnue'), DEFAULT_COLOR);
});
