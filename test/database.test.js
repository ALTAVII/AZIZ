const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Database, importLegacyJson } = require('../src/services/database');
const { MemoryDatabase } = require('../test-helpers/memoryDatabase');

const HOME = '111';
const PANEL = {
  channelId: 'c1',
  messageId: 'm1',
  roles: { '🎯': { roleId: 'r2', label: 'Valorant' }, '⚔️': { roleId: 'r1', label: 'L’été' } },
};

// Vraie base, facultative. Les tables sont effacées : son nom doit contenir « test ».
const REAL = {
  host: process.env.TEST_DB_HOST,
  port: Number(process.env.TEST_DB_PORT) || 3306,
  database: process.env.TEST_DB_NAME,
  user: process.env.TEST_DB_USER,
  password: process.env.TEST_DB_PASSWORD,
  sslMode: process.env.TEST_DB_SSL,
};
const skip = /test/i.test(REAL.database ?? '') ? false : 'TEST_DB_… non configuré';

/** Dossier temporaire contenant ces anciens fichiers (objets convertis en JSON, textes écrits tels quels). */
function legacyFiles(t, contents = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'database-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const files = {
    roleReactions: path.join(dir, 'roleReactions.json'),
    airport: path.join(dir, 'airportConfig.json'),
    log: path.join(dir, 'logConfig.json'),
  };
  const write = (key, content) =>
    fs.writeFileSync(files[key], typeof content === 'string' ? content : JSON.stringify(content));
  for (const [key, content] of Object.entries(contents)) write(key, content);
  return { files, write };
}

async function openReal(t) {
  const database = await Database.open(REAL);
  t.after(() => database.close());
  await database.execute('DELETE FROM aziz_guild_config', []);
  await database.execute('DELETE FROM aziz_settings', []);
  return database;
}

const ALL = {
  roleReactions: {
    ...PANEL,
    guilds: { 222: { channelId: 'c2', messageId: null, roles: {}, messages: { m2: { channelId: 'c2', roles: {} } } } },
  },
  airport: { guilds: { 111: { arrivee: { titre: 'Salut 🎉' } }, 222: { depart: { titre: 'Bye' } } } },
  log: { logChannelId: 'l', lastAnnouncedVersion: '1.8.0' },
};

async function checkFullImport(t, database) {
  const { files } = legacyFiles(t, ALL);
  await importLegacyJson(database, files, HOME);

  const panel = await database.getGuild('rolereact', HOME);
  assert.deepEqual(panel, { ...PANEL, messages: {} });
  assert.deepEqual(Object.keys(panel.roles), Object.keys(PANEL.roles), "l'ordre des jeux est gardé");
  assert.deepEqual(await database.getGuild('rolereact', '222'), ALL.roleReactions.guilds[222]);
  assert.deepEqual(await database.getGuild('airport', '111'), ALL.airport.guilds[111]);
  assert.deepEqual(await database.getGuild('airport', '222'), ALL.airport.guilds[222]);
  assert.deepEqual(await database.getSetting('log'), ALL.log);
  for (const [key, content] of Object.entries(ALL)) {
    assert.deepEqual(JSON.parse(fs.readFileSync(files[key], 'utf8')), content, 'fichier intact');
  }

  // Une seule fois : les changements faits ensuite ne sont pas écrasés
  await database.setGuild('airport', '111', { v: 'nouveau' });
  await importLegacyJson(database, files, HOME);
  assert.deepEqual(await database.getGuild('airport', '111'), { v: 'nouveau' });
}

test('import : tous les serveurs des trois fichiers, une seule fois', (t) => checkFullImport(t, new MemoryDatabase()));

test('import : des fichiers ajoutés après le premier démarrage complètent la base', async (t) => {
  const database = new MemoryDatabase();
  const { files, write } = legacyFiles(t);
  await importLegacyJson(database, files, HOME);
  await database.setGuild('airport', '111', { v: 'nouveau' });

  write('airport', { guilds: { 111: { v: 'ancien' }, 222: { v: 'ancien' } } });
  await importLegacyJson(database, files, HOME);
  assert.deepEqual(await database.getGuild('airport', '111'), { v: 'nouveau' });
  assert.deepEqual(await database.getGuild('airport', '222'), { v: 'ancien' });
});

test('import : un fichier illisible est gardé, puis importé une fois corrigé', async (t) => {
  const database = new MemoryDatabase();
  const { files, write } = legacyFiles(t, { airport: '{ "guilds": ', log: { logChannelId: 'l' } });
  await importLegacyJson(database, files, HOME);
  assert.equal(fs.readFileSync(files.airport, 'utf8'), '{ "guilds": ');
  assert.deepEqual(await database.getSetting('log'), { logChannelId: 'l' });

  write('airport', { guilds: { 111: { v: 1 } } });
  await importLegacyJson(database, files, HOME);
  assert.deepEqual(await database.getGuild('airport', '111'), { v: 1 });
});

test('import : sans GUILD_ID, l’ancien panneau attend au lieu d’être perdu', async (t) => {
  const database = new MemoryDatabase();
  const { files } = legacyFiles(t, { roleReactions: PANEL });
  await importLegacyJson(database, files, undefined);
  await importLegacyJson(database, files, HOME);
  assert.deepEqual(await database.getGuild('rolereact', HOME), { ...PANEL, messages: {} });
});

test('base injoignable : erreur claire', async () => {
  const options = { host: '127.0.0.1', port: 1, user: 'x', password: 'secret-x', database: 'x' };
  await assert.rejects(Database.open(options), (err) => {
    assert.match(err.message, /inaccessible : connexion refusée \(DB_HOST, DB_PORT\)/);
    assert.doesNotMatch(err.message, /secret-x/);
    return true;
  });
});

test('vraie base : import complet', { skip }, async (t) => checkFullImport(t, await openReal(t)));

test('vraie base : mauvais mot de passe', { skip }, async () => {
  await assert.rejects(Database.open({ ...REAL, password: 'faux' }), /mot de passe refusé/);
});

test('vraie base : des modifications simultanées sont toutes gardées', { skip }, async (t) => {
  const database = await openReal(t);
  const add = (i) => database.updateGuild('airport', 'a', (current) => ({ ...current, [`k${i}`]: i }));
  await Promise.all(Array.from({ length: 25 }, (_, i) => add(i)));
  assert.equal(Object.keys(await database.getGuild('airport', 'a')).length, 25);
});

test('vraie base : une erreur annule toute la modification', { skip }, async (t) => {
  const database = await openReal(t);
  const fail = () => {
    throw new Error('raté');
  };
  await assert.rejects(database.updateGuild('airport', 'a', fail), /raté/);
  assert.equal(await database.getGuild('airport', 'a'), null);
});

test('vraie base : le bot se reconnecte après une coupure', { skip }, async (t) => {
  const database = await openReal(t);
  const other = await Database.open(REAL);
  t.after(() => other.close());
  await database.setGuild('airport', 'a', { v: 1 });

  const cut = async () => {
    const [{ me }] = await other.execute('SELECT CONNECTION_ID() AS me', []);
    for (const { Id, db } of await other.execute('SHOW PROCESSLIST', [])) {
      if (Id !== me && db === REAL.database) await other.execute(`KILL ${Number(Id)}`, []).catch(() => {});
    }
  };
  await cut();
  assert.deepEqual(await database.getGuild('airport', 'a'), { v: 1 });
  await cut();
  await database.updateGuild('airport', 'a', () => ({ v: 2 }));
  assert.deepEqual(await database.getGuild('airport', 'a'), { v: 2 });
});
