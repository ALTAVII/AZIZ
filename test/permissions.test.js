process.env.GUILD_ID = process.env.GUILD_ID || '123456789012345678';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PermissionFlagsBits } = require('discord.js');
const { canUse } = require('../src/utils/permissions');
const { ADMIN_ROLE_ID, GUILD_ID } = require('../src/config');
const personnalisation = require('../src/commands/utility/personnalisation');

/** Fabrique une interaction minimale avec un membre ayant ces rôles / permissions. */
function interactionWith({ roles = [], permissions = [], guildId = GUILD_ID } = {}, hasMember = true) {
  if (!hasMember) return { member: null };
  const roleSet = new Set(roles);
  const permSet = new Set(permissions);
  return {
    guildId,
    member: { roles: { cache: { has: (id) => roleSet.has(id) } }, permissions: { has: (p) => permSet.has(p) } },
  };
}

test('sans restriction : tout le monde peut utiliser la commande', () => {
  assert.equal(canUse(interactionWith(), undefined), true);
  assert.equal(canUse(interactionWith({}, false), undefined), true);
});

test('admin : rôle dédié ou permission Administrateur, sinon refus', () => {
  assert.equal(canUse(interactionWith({ roles: [ADMIN_ROLE_ID] }), 'admin'), true);
  assert.equal(canUse(interactionWith({ permissions: [PermissionFlagsBits.Administrator] }), 'admin'), true);
  assert.equal(canUse(interactionWith({ permissions: [PermissionFlagsBits.BanMembers] }), 'admin'), false);
  assert.equal(canUse(interactionWith(), 'admin'), false);
});

test('admin : le rôle dédié ne compte pas sur un autre serveur (permission Administrateur requise)', () => {
  if (!GUILD_ID) return;
  assert.equal(canUse(interactionWith({ roles: [ADMIN_ROLE_ID], guildId: 'autre' }), 'admin'), false);
  assert.equal(
    canUse(interactionWith({ permissions: [PermissionFlagsBits.Administrator], guildId: 'autre' }), 'admin'),
    true,
  );
});

test('home-admin : réservé aux admins du serveur principal', () => {
  const admin = [PermissionFlagsBits.Administrator];
  assert.equal(canUse(interactionWith({ permissions: admin }), 'home-admin'), true);
  assert.equal(canUse(interactionWith({ roles: [ADMIN_ROLE_ID] }), 'home-admin'), true);
  assert.equal(canUse(interactionWith(), 'home-admin'), false);
  assert.equal(canUse(interactionWith({ permissions: admin, guildId: 'autre' }), 'home-admin'), false);
  assert.equal(canUse(interactionWith({}, false), 'home-admin'), false);
});

test('/personnalisation : un clic depuis un autre serveur est refusé', async () => {
  const replies = [];
  const interaction = {
    ...interactionWith({ permissions: [PermissionFlagsBits.Administrator], guildId: 'autre' }),
    reply: async (payload) => replies.push(payload),
    update: async () => assert.fail('le panneau ne doit pas continuer'),
  };
  await personnalisation.buttons.perso(interaction, 'nom');
  assert.match(replies[0].content, /serveur principal/);
});

test('admin : refusé en DM (pas de membre)', () => {
  assert.equal(canUse(interactionWith({}, false), 'admin'), false);
});

test('modération : la permission précise suffit, les admins passent aussi', () => {
  const access = { mod: PermissionFlagsBits.KickMembers };

  assert.equal(canUse(interactionWith({ permissions: [PermissionFlagsBits.KickMembers] }), access), true);
  assert.equal(canUse(interactionWith({ roles: [ADMIN_ROLE_ID] }), access), true);
  assert.equal(canUse(interactionWith({ permissions: [PermissionFlagsBits.Administrator] }), access), true);
  assert.equal(canUse(interactionWith({ permissions: [PermissionFlagsBits.BanMembers] }), access), false);
  assert.equal(canUse(interactionWith({}, false), access), false);
});
