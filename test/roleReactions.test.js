const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { _setDatabase, closeDatabase } = require('../src/services/database');
const { MemoryDatabase } = require('../test-helpers/memoryDatabase');

const {
  loadRoleReactions,
  saveRoleReactions,
  buildRoleReactEmbed,
  parseMessageReference,
  findRoleReaction,
  addMessageRoleReaction,
  removeMessageRoleReaction,
} = require('../src/services/roleReactions');

const GUILD_ID = 'guild_123';

beforeEach(() => _setDatabase(new MemoryDatabase()));
afterEach(closeDatabase);

test('parseMessageReference extrait les identifiants depuis une URL Discord ou un ID brut', () => {
  // URL standard
  assert.deepEqual(parseMessageReference('https://discord.com/channels/111222/333444/555666'), {
    guildId: '111222',
    channelId: '333444',
    messageId: '555666',
  });

  // URL Canary / PTB
  assert.deepEqual(parseMessageReference('https://canary.discord.com/channels/111222/333444/555666'), {
    guildId: '111222',
    channelId: '333444',
    messageId: '555666',
  });
  assert.deepEqual(parseMessageReference('https://ptb.discord.com/channels/111222/333444/555666/'), {
    guildId: '111222',
    channelId: '333444',
    messageId: '555666',
  });

  // ID brut avec salon de secours
  assert.deepEqual(parseMessageReference('555666777888999000', '333444'), {
    channelId: '333444',
    messageId: '555666777888999000',
  });

  // Valeurs invalides
  assert.equal(parseMessageReference(''), null);
  assert.equal(parseMessageReference('salut tout le monde'), null);
  assert.equal(parseMessageReference(null), null);
});

test('addMessageRoleReaction ajoute un rôle-réaction sur un message existant', async () => {
  await addMessageRoleReaction(GUILD_ID, {
    channelId: 'chan_1',
    messageId: 'msg_1',
    emoji: '🎮',
    roleId: 'role_gamer',
    label: 'Gamer',
  });

  const config = await loadRoleReactions(GUILD_ID);
  assert.ok(config.messages['msg_1']);
  assert.equal(config.messages['msg_1'].channelId, 'chan_1');
  assert.deepEqual(config.messages['msg_1'].roles['🎮'], { roleId: 'role_gamer', label: 'Gamer' });

  // Recherche du rôle réaction
  const entry = await findRoleReaction(GUILD_ID, 'msg_1', '🎮');
  assert.deepEqual(entry, { roleId: 'role_gamer', label: 'Gamer' });
});

test('findRoleReaction tolère la variation unicode \\uFE0F et les custom emojis', async () => {
  await addMessageRoleReaction(GUILD_ID, {
    channelId: 'chan_1',
    messageId: 'msg_1',
    emoji: '⚔️', // avec sélecteur de variation
    roleId: 'role_warrior',
    label: 'Guerrier',
  });

  // Recherche avec l'emoji sans variation selector
  const foundWithoutVS = await findRoleReaction(GUILD_ID, 'msg_1', '⚔');
  assert.deepEqual(foundWithoutVS, { roleId: 'role_warrior', label: 'Guerrier' });

  // Custom emoji
  await addMessageRoleReaction(GUILD_ID, {
    channelId: 'chan_1',
    messageId: 'msg_1',
    emoji: '<:custom_pepe:999888777>',
    roleId: 'role_pepe',
    label: 'Pepe',
  });

  const foundCustom = await findRoleReaction(GUILD_ID, 'msg_1', '<:custom_pepe:999888777>', { id: '999888777' });
  assert.deepEqual(foundCustom, { roleId: 'role_pepe', label: 'Pepe' });
});

test('findRoleReaction vérifie aussi le panneau principal par défaut', async () => {
  await saveRoleReactions(
    {
      channelId: 'chan_main',
      messageId: 'panel_main',
      roles: { '🎯': { roleId: 'role_archer', label: 'Archer' } },
      messages: {},
    },
    GUILD_ID,
  );

  const foundOnPanel = await findRoleReaction(GUILD_ID, 'panel_main', '🎯');
  assert.deepEqual(foundOnPanel, { roleId: 'role_archer', label: 'Archer' });

  // Message inconnu
  assert.equal(await findRoleReaction(GUILD_ID, 'unknown_msg', '🎯'), undefined);
});

test('removeMessageRoleReaction supprime un rôle-réaction et nettoie le message si vide', async () => {
  await addMessageRoleReaction(GUILD_ID, {
    channelId: 'chan_1',
    messageId: 'msg_1',
    emoji: '🎮',
    roleId: 'role_gamer',
    label: 'Gamer',
  });
  await addMessageRoleReaction(GUILD_ID, {
    channelId: 'chan_1',
    messageId: 'msg_1',
    emoji: '🎵',
    roleId: 'role_dj',
    label: 'DJ',
  });

  // Retirer un emoji
  const { removed } = await removeMessageRoleReaction(GUILD_ID, 'msg_1', '🎮');
  assert.equal(removed, true);

  const configAfterOne = await loadRoleReactions(GUILD_ID);
  assert.equal(configAfterOne.messages['msg_1'].roles['🎮'], undefined);
  assert.ok(configAfterOne.messages['msg_1'].roles['🎵']);

  // Retirer le dernier emoji -> le message est nettoyé
  await removeMessageRoleReaction(GUILD_ID, 'msg_1', '🎵');
  const configAfterBoth = await loadRoleReactions(GUILD_ID);
  assert.equal(configAfterBoth.messages['msg_1'], undefined);
});

test('buildRoleReactEmbed génère un embed avec les jeux configurés', () => {
  const embed = buildRoleReactEmbed({
    roles: {
      '🎮': { label: 'GTA V' },
      '🚀': { label: 'Starfield' },
    },
  });
  assert.equal(embed.data.title, '🎮 Rôles par jeu');
  assert.ok(embed.data.description.includes('GTA V'));
  assert.ok(embed.data.description.includes('Starfield'));
});
