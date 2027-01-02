const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PermissionFlagsBits } = require('discord.js');
const { loadCommands, collectHandlers } = require('../src/commands');
const { buildPayloads } = require('../src/services/deployCommands');

const commands = loadCommands();

const ADMIN_COMMANDS = [
  'mute',
  'sourd',
  'rolereact-setup',
  'rolereact-add',
  'rolereact-remove',
  'clear',
  'warn',
  'embed',
  'envoyer',
];

test('les 26 commandes sont chargées', () => {
  assert.equal(commands.size, 26);
});

test('chaque commande respecte les limites de Discord (nom ≤ 32, description ≤ 100)', () => {
  for (const command of commands.values()) {
    const json = command.data.toJSON();
    assert.ok(json.name.length <= 32, `/${json.name}: nom trop long`);
    assert.ok(json.description.length > 0 && json.description.length <= 100, `/${json.name}: description invalide`);
    assert.equal(json.name, json.name.toLowerCase(), `/${json.name}: le nom doit être en minuscules`);
  }
});

test("droits d'accès : mêmes commandes admin / modération qu'avant le découpage", () => {
  const admin = [...commands.values()].filter((c) => c.access === 'admin').map((c) => c.data.name);
  assert.deepEqual(admin.sort(), [...ADMIN_COMMANDS].sort());
  assert.equal(commands.get('personnalisation').access, 'home-admin');

  const mod = Object.fromEntries(
    [...commands.values()].filter((c) => c.access?.mod).map((c) => [c.data.name, c.access.mod]),
  );
  assert.deepEqual(mod, {
    kick: PermissionFlagsBits.KickMembers,
    ban: PermissionFlagsBits.BanMembers,
    unban: PermissionFlagsBits.BanMembers,
    timeout: PermissionFlagsBits.ModerateMembers,
    untimeout: PermissionFlagsBits.ModerateMembers,
    aéroport: PermissionFlagsBits.ManageGuild,
  });
});

test('seules /jouer et /stop sont accessibles en DM, les autres sont limitées aux serveurs', () => {
  const { guildCommands, globalCommands } = buildPayloads(commands);

  assert.deepEqual(globalCommands.map((c) => c.name).sort(), ['jouer', 'stop']);
  assert.equal(guildCommands.length, 24);
  for (const command of globalCommands) {
    assert.deepEqual(command.contexts, [0, 1, 2]);
    assert.deepEqual(command.integration_types, [0, 1]);
  }
  for (const command of guildCommands) {
    assert.deepEqual(command.contexts, [0]);
    assert.deepEqual(command.integration_types, [0]);
  }
});

test('les boutons clear / help / musique / perso / playgame sont routés vers un gestionnaire', () => {
  const handlers = collectHandlers(commands);

  assert.deepEqual([...handlers.keys()].sort(), ['clear', 'help', 'musique', 'perso', 'playgame']);
  for (const handler of handlers.values()) assert.equal(typeof handler, 'function');
});
