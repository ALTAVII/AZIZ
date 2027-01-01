const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Database, importLegacyJson } = require('../src/services/database');

const HOME = '111';
const PANEL = { channelId: 'c1', messageId: 'm1', roles: { '🎯': { roleId: 'r1', label: 'Valorant' } } };

/** Dossier temporaire contenant ces anciens fichiers (objets convertis en JSON, textes écrits tels quels). */
function setup(t, contents = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'database-test-'));
  const files = {
    roleReactions: path.join(dir, 'roleReactions.json'),
    airport: path.join(dir, 'airportConfig.json'),
    log: path.join(dir, 'logConfig.json'),
  };
  const write = (key, content) =>
    fs.writeFileSync(files[key], typeof content === 'string' ? content : JSON.stringify(content));
  for (const [key, content] of Object.entries(contents)) write(key, content);

  const file = path.join(dir, 'data', 'aziz.db');
  const opened = [];
  const open = () => {
    const database = new Database(file);
    opened.push(database);
    return database;
  };
  t.after(() => {
    for (const database of opened) {
      try {
        database.close();
      } catch {
        // déjà fermée par le test
      }
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { file, files, write, open };
}

test('les configurations sont conservées après fermeture, serveur par serveur', (t) => {
  const { open } = setup(t);
  const first = open();
  first.setGuild('airport', 'a', { x: 1 });
  first.setGuild('airport', 'b', { x: 2 });
  first.setGuild('rolereact', 'a', { x: 3 });
  first.setGuild('airport', 'a', { x: 4 });
  first.setSetting('log', { logChannelId: 'l' });
  first.close();

  const second = open();
  assert.deepEqual(second.getGuild('airport', 'a'), { x: 4 });
  assert.deepEqual(second.getGuild('airport', 'b'), { x: 2 });
  assert.deepEqual(second.getGuild('rolereact', 'a'), { x: 3 });
  assert.deepEqual(second.getSetting('log'), { logChannelId: 'l' });
  assert.equal(second.getGuild('airport', 'inconnu'), null);
});

test('transaction : une erreur annule tout', (t) => {
  const database = setup(t).open();
  database.setGuild('airport', 'a', { x: 1 });
  assert.throws(
    () =>
      database.transaction(() => {
        database.setGuild('airport', 'a', { x: 2 });
        throw new Error('raté');
      }),
    /raté/,
  );
  assert.deepEqual(database.getGuild('airport', 'a'), { x: 1 });
});

test('base illisible : erreur, et le fichier reste intact', (t) => {
  const { file, open } = setup(t);
  fs.mkdirSync(path.dirname(file));
  fs.writeFileSync(file, 'ceci n’est pas une base SQLite'.repeat(50));
  const before = fs.readFileSync(file);
  assert.throws(open);
  assert.deepEqual(fs.readFileSync(file), before);
});

test('import : tous les serveurs des trois fichiers, sans toucher aux fichiers', (t) => {
  const other = { channelId: 'c2', messageId: null, roles: {}, messages: { m2: { channelId: 'c2', roles: {} } } };
  const contents = {
    roleReactions: { ...PANEL, guilds: { 222: other } },
    airport: { guilds: { 111: { arrivee: { titre: 'Salut' } }, 222: { depart: { titre: 'Bye' } } } },
    log: { logChannelId: 'l', lastAnnouncedVersion: '1.8.0' },
  };
  const { files, open } = setup(t, contents);
  const database = open();
  importLegacyJson(database, files, HOME);

  assert.deepEqual(database.getGuild('rolereact', HOME), { ...PANEL, messages: {} });
  assert.deepEqual(database.getGuild('rolereact', '222'), other);
  assert.deepEqual(database.getGuild('airport', '111'), contents.airport.guilds[111]);
  assert.deepEqual(database.getGuild('airport', '222'), contents.airport.guilds[222]);
  assert.deepEqual(database.getSetting('log'), contents.log);
  for (const [key, content] of Object.entries(contents)) {
    assert.deepEqual(JSON.parse(fs.readFileSync(files[key], 'utf8')), content);
  }
});

test('import : une seule fois, les changements faits ensuite ne sont pas écrasés', (t) => {
  const { files, open } = setup(t, { airport: { guilds: { 111: { v: 'ancien' } } } });
  const database = open();
  importLegacyJson(database, files, HOME);
  database.setGuild('airport', '111', { v: 'nouveau' });
  importLegacyJson(database, files, HOME);
  assert.deepEqual(database.getGuild('airport', '111'), { v: 'nouveau' });
});

test('import : des fichiers ajoutés après le premier démarrage complètent la base', (t) => {
  const { files, write, open } = setup(t);
  const database = open();
  importLegacyJson(database, files, HOME);
  database.setGuild('airport', '111', { v: 'nouveau' });

  write('airport', { guilds: { 111: { v: 'ancien' }, 222: { v: 'ancien' } } });
  importLegacyJson(database, files, HOME);
  assert.deepEqual(database.getGuild('airport', '111'), { v: 'nouveau' });
  assert.deepEqual(database.getGuild('airport', '222'), { v: 'ancien' });
});

test('import : un fichier illisible est gardé, puis importé une fois corrigé', (t) => {
  const { files, write, open } = setup(t, { airport: '{ "guilds": ', log: { logChannelId: 'l' } });
  const database = open();
  importLegacyJson(database, files, HOME);
  assert.equal(fs.readFileSync(files.airport, 'utf8'), '{ "guilds": ');
  assert.deepEqual(database.getSetting('log'), { logChannelId: 'l' });

  write('airport', { guilds: { 111: { v: 1 } } });
  importLegacyJson(database, files, HOME);
  assert.deepEqual(database.getGuild('airport', '111'), { v: 1 });
});

test('import : sans GUILD_ID, l’ancien panneau attend au lieu d’être perdu', (t) => {
  const { files, open } = setup(t, { roleReactions: PANEL });
  const database = open();
  importLegacyJson(database, files, undefined);
  importLegacyJson(database, files, HOME);
  assert.deepEqual(database.getGuild('rolereact', HOME), { ...PANEL, messages: {} });
});
