const { test, beforeEach, afterEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ChannelType } = require('discord.js');
const { createJsonStore } = require('../src/utils/jsonStore');
const {
  DISCORD_LIMITS,
  normalizeHexColor,
  hexToInt,
  loadAirportConfig,
  saveAirportConfig,
  updateAirportConfig,
  formatJoinedDuration,
  replaceVariables,
  buildAirportEmbed,
  migrateAirportChannel,
  markPendingOnChannelDelete,
  resolvePendingOnChannelCreate,
  _setStore,
} = require('../src/services/airportConfig');
const { generateAirportBanner, toDrawableText } = require('../src/services/airportBanner');
const { handleMemberEvent, handleChannelDelete, handleChannelCreate } = require('../src/services/airport');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'airport-test-'));
const testFile = path.join(tmpDir, 'airportConfig.json');
const GUILD_ID = 'guild_airport_1';

beforeEach(() => {
  if (fs.existsSync(testFile)) fs.unlinkSync(testFile);
  _setStore(createJsonStore(testFile, () => ({ guilds: {} })));
});

afterEach(() => {
  if (fs.existsSync(testFile)) fs.unlinkSync(testFile);
});

after(() => {
  _setStore(null);
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('normalizeHexColor et hexToInt valident et normalisent les couleurs hexadécimales', () => {
  assert.equal(normalizeHexColor('#d9714e'), '#D9714E');
  assert.equal(normalizeHexColor('57f287'), '#57F287');
  assert.equal(normalizeHexColor('  #00ff00  '), '#00FF00');
  assert.equal(hexToInt('#D9714E'), 0xd9714e);

  assert.equal(normalizeHexColor('#12345'), null);
  assert.equal(normalizeHexColor('#GGGGGG'), null);
  assert.equal(normalizeHexColor('rouge'), null);
  assert.equal(normalizeHexColor(''), null);
  assert.equal(normalizeHexColor(null), null);
  assert.equal(hexToInt('invalide'), null);
});

test('replaceVariables remplace les variables et limite {joined} au départ uniquement', () => {
  const ctx = {
    user: 'DraftMan',
    server: 'DraftBot Support',
    memberCount: 42,
    joined: '6 ans',
  };

  assert.equal(
    replaceVariables('Bienvenue {user} sur {server} ({memberCount}) - {joined}', ctx, 'arrivee'),
    'Bienvenue DraftMan sur DraftBot Support (42) - {joined}',
  );

  assert.equal(
    replaceVariables('À bientôt {user} de {server} ({memberCount}), rejoint il y a {joined}', ctx, 'depart'),
    'À bientôt DraftMan de DraftBot Support (42), rejoint il y a 6 ans',
  );

  // Pas de double substitution si le pseudo contient littéralement "{server}"
  assert.equal(
    replaceVariables('Salut {user} !', { user: '{server}', server: 'MonServeur' }, 'arrivee'),
    'Salut {server} !',
  );
});

test('formatJoinedDuration formate en français (ans/mois/jours) et gère null', () => {
  const now = Date.UTC(2026, 11, 11, 12, 0, 0);
  const sixYearsAgo = Date.UTC(2020, 11, 11, 12, 0, 0);
  const oneYearTwoMonthsAgo = Date.UTC(2025, 9, 11, 12, 0, 0);
  const threeMonthsAgo = Date.UTC(2026, 8, 11, 12, 0, 0);
  const fiveDaysAgo = Date.UTC(2026, 11, 6, 12, 0, 0);

  assert.equal(formatJoinedDuration(sixYearsAgo, now), '6 ans');
  assert.equal(formatJoinedDuration(oneYearTwoMonthsAgo, now), '1 an et 2 mois');
  assert.equal(formatJoinedDuration(threeMonthsAgo, now), '3 mois');
  assert.equal(formatJoinedDuration(fiveDaysAgo, now), '5 jours');
  assert.equal(formatJoinedDuration(null, now), 'quelque temps');
  assert.equal(formatJoinedDuration(undefined, now), 'quelque temps');
});

test('buildAirportEmbed respecte les limites Discord et applique la couleur et image', () => {
  const embed = buildAirportEmbed({
    block: {
      couleur: '#D9714E',
      titre: 'T'.repeat(300),
      description: 'D'.repeat(4200),
      piedDePage: 'F'.repeat(2100),
    },
    type: 'depart',
    context: { user: 'Alice', server: 'Test', memberCount: 10, joined: '2 mois' },
    bannerAttachmentName: 'airport-depart.png',
  });

  assert.equal(embed.data.color, 0xd9714e);
  assert.equal(embed.data.title.length, DISCORD_LIMITS.title);
  assert.equal(embed.data.description.length, DISCORD_LIMITS.description);
  assert.equal(embed.data.footer.text.length, DISCORD_LIMITS.footer);
  assert.equal(embed.data.image.url, 'attachment://airport-depart.png');
});

test('loadAirportConfig fournit les valeurs par défaut et isole les serveurs', () => {
  const cfg = loadAirportConfig(GUILD_ID);
  assert.equal(cfg.arrivee.actif, false);
  assert.equal(cfg.depart.couleur, '#D9714E');
  assert.equal(cfg.depart.titre, 'Un membre vient de partir... 😢');
  assert.equal(cfg.arrivee.titre, "Un nouveau membre vient d'arriver ! 🎉");

  saveAirportConfig(
    {
      arrivee: { channelId: 'chan_arr', actif: true, couleur: '#112233' },
      depart: { channelId: 'chan_dep', actif: false },
    },
    GUILD_ID,
  );

  const loaded1 = loadAirportConfig(GUILD_ID);
  const loaded2 = loadAirportConfig('autre_serveur');
  assert.equal(loaded1.arrivee.channelId, 'chan_arr');
  assert.equal(loaded1.arrivee.couleur, '#112233');
  assert.equal(loaded1.depart.channelId, 'chan_dep');
  assert.equal(loaded2.arrivee.channelId, null);
});

test('migrateAirportChannel met à jour arrivée et/ou départ lors de /clear sans créer de faux fichier', () => {
  // Aucune config -> ne crée pas le fichier inutilement
  assert.deepEqual(migrateAirportChannel(GUILD_ID, 'chan_old', 'chan_new'), []);
  assert.equal(fs.existsSync(testFile), false);

  updateAirportConfig((c) => {
    c.arrivee.channelId = 'chan_shared';
    c.arrivee.actif = true;
    c.depart.channelId = 'chan_shared';
    c.depart.actif = true;
  }, GUILD_ID);

  const migrated = migrateAirportChannel(GUILD_ID, 'chan_shared', 'chan_cloned');
  assert.deepEqual(migrated, ['arrivee', 'depart']);

  const updated = loadAirportConfig(GUILD_ID);
  assert.equal(updated.arrivee.channelId, 'chan_cloned');
  assert.equal(updated.depart.channelId, 'chan_cloned');
  assert.equal(updated.arrivee.pendingChannelName, null);
});

test('markPendingOnChannelDelete et resolvePendingOnChannelCreate gèrent séparation arrivée/départ', () => {
  updateAirportConfig((c) => {
    c.arrivee.channelId = 'chan_arr';
    c.arrivee.actif = true;
    c.arrivee.configuredBy = 'user_1';
    c.depart.channelId = 'chan_dep';
    c.depart.actif = true;
    c.depart.configuredBy = 'user_2';
  }, GUILD_ID);

  const affected = markPendingOnChannelDelete(GUILD_ID, 'chan_arr', 'bienvenue');
  assert.deepEqual(affected, [{ type: 'arrivee', configuredBy: 'user_1' }]);

  const afterDelete = loadAirportConfig(GUILD_ID);
  assert.equal(afterDelete.arrivee.channelId, null);
  assert.equal(afterDelete.arrivee.pendingChannelName, 'bienvenue');
  assert.equal(afterDelete.arrivee.actif, false);
  // Le salon départ n'est pas affecté
  assert.equal(afterDelete.depart.channelId, 'chan_dep');
  assert.equal(afterDelete.depart.actif, true);

  // Un salon au nom différent ne réactive pas
  assert.deepEqual(resolvePendingOnChannelCreate(GUILD_ID, 'chan_other', 'general'), []);

  // La recréation d'un salon nommé "bienvenue" réassocie et réactive l'arrivée
  const restored = resolvePendingOnChannelCreate(GUILD_ID, 'chan_arr_new', 'bienvenue');
  assert.deepEqual(restored, ['arrivee']);

  const afterCreate = loadAirportConfig(GUILD_ID);
  assert.equal(afterCreate.arrivee.channelId, 'chan_arr_new');
  assert.equal(afterCreate.arrivee.pendingChannelName, null);
  assert.equal(afterCreate.arrivee.actif, true);
});

test('generateAirportBanner génère un PNG valide sans police personnalisée et sans avatar', async () => {
  const buffer = await generateAirportBanner('À bientôt', null, 'DraftBot Support', { ringColor: '#D9714E' });
  assert.ok(Buffer.isBuffer(buffer));
  assert.ok(buffer.length > 100);
  // Signature PNG : 89 50 4E 47
  assert.deepEqual([...buffer.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
});

test('toDrawableText convertit les lettres stylisées et retire les emojis', () => {
  assert.equal(toDrawableText('𝑪𝒂𝒏𝚤𝒎'), 'Canım');
  assert.equal(toDrawableText('🎮 𝕄𝕒𝕝𝕚𝕒 🐈‍⬛ ❤️'), 'Malia');
  assert.equal(toDrawableText("Dictature de l'Élite 2"), "Dictature de l'Élite 2");
  assert.equal(toDrawableText('🔥'), '');
  assert.equal(toDrawableText(null), '');
});

test('handleMemberEvent ne fait rien si désactivé ou salon inexistant, et envoie sans ping sinon', async () => {
  const sentPayloads = [];
  const fakeGuild = {
    id: GUILD_ID,
    name: 'Test Server',
    memberCount: 15,
    channels: {
      cache: new Map([
        [
          'chan_ok',
          {
            id: 'chan_ok',
            name: 'bienvenue',
            isTextBased: () => true,
            send: async (payload) => sentPayloads.push(payload),
          },
        ],
      ]),
      fetch: async () => null,
    },
  };
  const fakeMember = {
    id: '123456789012345678',
    guild: fakeGuild,
    displayName: 'Alice',
    joinedTimestamp: null,
    user: {
      username: 'alice',
      displayAvatarURL: () => null,
    },
  };

  // Désactivé par défaut -> rien envoyé
  await handleMemberEvent(fakeMember, 'arrivee');
  assert.equal(sentPayloads.length, 0);

  // Salon inexistant -> log seulement, pas d'erreur
  updateAirportConfig((c) => {
    c.arrivee.channelId = 'chan_inexistant';
    c.arrivee.actif = true;
  }, GUILD_ID);
  await handleMemberEvent(fakeMember, 'arrivee');
  assert.equal(sentPayloads.length, 0);

  // Salon valide -> envoi embed + bannière avec allowedMentions vide
  updateAirportConfig((c) => {
    c.arrivee.channelId = 'chan_ok';
    c.arrivee.actif = true;
    c.arrivee.titre = 'Salut {user}';
    c.depart.channelId = 'chan_ok';
    c.depart.actif = true;
  }, GUILD_ID);
  await handleMemberEvent(fakeMember, 'arrivee');
  assert.equal(sentPayloads.length, 1);
  assert.deepEqual(sentPayloads[0].allowedMentions, { parse: [] });
  assert.equal(sentPayloads[0].embeds[0].data.description, 'Bienvenue <@123456789012345678> sur Test Server ! 👋');
  assert.equal(sentPayloads[0].embeds[0].data.title, 'Salut Alice');
  assert.equal(sentPayloads[0].files.length, 1);

  // Départ -> pseudo, pas de mention
  await handleMemberEvent(fakeMember, 'depart');
  assert.equal(sentPayloads[1].embeds[0].data.description, 'À bientôt Alice ! 👋');
});

test('handleChannelDelete envoie un MP (ou log sans planter si MP fermé) et handleChannelCreate confirme', async () => {
  updateAirportConfig((c) => {
    c.depart.channelId = 'chan_dep';
    c.depart.actif = true;
    c.depart.configuredBy = 'user_cfg';
  }, GUILD_ID);

  const dmMessages = [];
  const channelMessages = [];

  const deletedChannel = {
    id: 'chan_dep',
    name: 'au-revoir',
    guildId: GUILD_ID,
    guild: { id: GUILD_ID, name: 'Test Guild', ownerId: 'owner_1' },
    client: {
      users: {
        fetch: async (id) => {
          if (id === 'user_cfg') {
            return {
              send: async (msg) => {
                dmMessages.push(msg);
              },
            };
          }
          throw new Error('Unknown user');
        },
      },
    },
  };

  await handleChannelDelete(deletedChannel);
  assert.equal(dmMessages.length, 1);
  assert.ok(dmMessages[0].includes("d'au revoir"));
  assert.ok(dmMessages[0].includes('#au-revoir'));

  // Création du salon avec le même nom -> réactive et envoie un message
  const createdChannel = {
    id: 'chan_dep_new',
    name: 'au-revoir',
    type: ChannelType.GuildText,
    guildId: GUILD_ID,
    guild: { id: GUILD_ID, name: 'Test Guild' },
    send: async (msg) => {
      channelMessages.push(msg);
    },
  };

  await handleChannelCreate(createdChannel);
  assert.equal(channelMessages.length, 1);
  assert.ok(channelMessages[0].includes("d'au revoir"));
  assert.ok(channelMessages[0].includes('de nouveau actif'));

  // Même si l'envoi du MP échoue, handleChannelDelete ne plante pas
  deletedChannel.id = 'chan_dep_new';
  deletedChannel.client.users.fetch = async () => ({
    send: async () => {
      throw new Error('Cannot send messages to this user');
    },
  });
  await handleChannelDelete(deletedChannel);
  assert.equal(loadAirportConfig(GUILD_ID).depart.pendingChannelName, 'au-revoir');
});
