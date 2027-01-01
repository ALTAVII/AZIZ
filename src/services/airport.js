// ============================================================
// airport.js — Envoi des messages d'arrivée / départ et gestion des salons
// ============================================================

const { AttachmentBuilder, ChannelType } = require('discord.js');
const {
  loadAirportConfig,
  formatJoinedDuration,
  buildAirportEmbed,
  markPendingOnChannelDelete,
  resolvePendingOnChannelCreate,
} = require('./airportConfig');
const { generateAirportBanner } = require('./airportBanner');
const { createLogger } = require('../logger');

const log = createLogger('airport');

const TYPE_LABELS = {
  arrivee: "d'arrivée",
  depart: "d'au revoir",
};

/**
 * Construit la charge utile complète d'un message d'arrivée ou de départ (embed + bannière).
 * Si la génération de la bannière échoue, retourne l'embed sans image.
 * @param {{
 *   block: object,
 *   type: 'arrivee' | 'depart',
 *   userId?: string | null,
 *   userDisplayName: string,
 *   avatarUrl: string | null,
 *   guild: import('discord.js').Guild,
 *   joinedTimestamp: number | null | undefined,
 * }} params
 */
async function buildAirportMessagePayload({ block, type, userId, userDisplayName, avatarUrl, guild, joinedTimestamp }) {
  const bannerTitle = type === 'arrivee' ? 'Bienvenue' : 'À bientôt';
  const attachmentName = `airport-${type}.png`;

  let files = [];
  let hasBanner = false;

  try {
    const buffer = await generateAirportBanner(bannerTitle, avatarUrl, guild.name, { ringColor: block.couleur });
    files = [new AttachmentBuilder(buffer, { name: attachmentName })];
    hasBanner = true;
  } catch (err) {
    log.warn(`Génération de la bannière impossible (${type}, serveur ${guild.id}) :`, err);
  }

  const embed = buildAirportEmbed({
    block,
    type,
    context: {
      user: userDisplayName,
      // Au départ on garde le pseudo : la mention d'un membre parti peut s'afficher en ID brut.
      userMention: type === 'arrivee' && userId ? `<@${userId}>` : null,
      server: guild.name,
      memberCount: guild.memberCount,
      joined: formatJoinedDuration(joinedTimestamp),
    },
    bannerAttachmentName: hasBanner ? attachmentName : null,
  });

  return {
    embeds: [embed],
    files,
    allowedMentions: { parse: [] },
  };
}

/**
 * Gère l'arrivée ou le départ d'un membre sur un serveur.
 * @param {import('discord.js').GuildMember | import('discord.js').PartialGuildMember} member
 * @param {'arrivee' | 'depart'} type
 */
async function handleMemberEvent(member, type) {
  const guild = member?.guild;
  if (!guild) return;

  const config = await loadAirportConfig(guild.id);
  const block = config[type];
  if (!block.actif || !block.channelId) return;

  const channel =
    guild.channels.cache.get(block.channelId) || (await guild.channels.fetch(block.channelId).catch(() => null));
  if (!channel || !channel.isTextBased()) {
    log.warn(
      `Salon ${block.channelId} introuvable ou non textuel sur ${guild.name} (${guild.id}) — envoi ${type} ignoré.`,
    );
    return;
  }

  const userDisplayName = member.displayName || member.user?.globalName || member.user?.username || 'Membre';
  const avatarUrl = member.user?.displayAvatarURL({ extension: 'png', size: 256 }) ?? null;

  try {
    const payload = await buildAirportMessagePayload({
      block,
      type,
      userId: member.id,
      userDisplayName,
      avatarUrl,
      guild,
      joinedTimestamp: member.joinedTimestamp,
    });
    await channel.send(payload);
  } catch (err) {
    log.error(`Échec de l'envoi du message ${type} dans #${channel.name} (${guild.id}) :`, err);
  }
}

/**
 * Envoie un MP à la personne ayant configuré le bloc (ou au propriétaire du serveur).
 * Un échec de MP est loggé sans jamais faire planter le bot.
 */
async function notifyChannelDeleted(channel, type, configuredBy) {
  const guild = channel.guild;
  let targetUserId = configuredBy || guild.ownerId;
  if (!targetUserId) {
    const owner = await guild.fetchOwner().catch(() => null);
    targetUserId = owner?.id ?? null;
  }

  if (!targetUserId) {
    log.warn(`Impossible d'identifier le destinataire pour notifier la suppression de #${channel.name} (${guild.id}).`);
    return;
  }

  try {
    const user = await channel.client.users.fetch(targetUserId);
    await user.send(
      `⚠️ Sur le serveur **${guild.name}**, le salon **#${channel.name}** configuré pour les messages **${TYPE_LABELS[type]}** a été supprimé.\n` +
        `Ce bloc a été mis en attente : si un salon textuel nommé **#${channel.name}** est recréé, il sera automatiquement associé et réactivé.`,
    );
  } catch (err) {
    log.warn(
      `Impossible d'envoyer un MP à ${targetUserId} suite à la suppression de #${channel.name} : ${err.message}`,
    );
  }
}

/**
 * Gère la suppression d'un salon : met en attente le bloc configuré (s'il n'a pas déjà
 * été migré par /clear) et prévient `configuredBy` ou le propriétaire du serveur.
 * @param {import('discord.js').DMChannel | import('discord.js').GuildChannel} channel
 */
async function handleChannelDelete(channel) {
  if (!channel?.guildId || !channel.guild) return;

  const affected = await markPendingOnChannelDelete(channel.guildId, channel.id, channel.name);
  if (affected.length === 0) return;

  log.info(
    `Salon #${channel.name} (${channel.id}) supprimé sur ${channel.guild.name} — bloc(s) mis en attente : ${affected.map((a) => a.type).join(', ')}`,
  );

  for (const { type, configuredBy } of affected) {
    await notifyChannelDeleted(channel, type, configuredBy);
  }
}

/**
 * Gère la création d'un salon textuel : réassocie et réactive les blocs en attente
 * portant le même nom.
 * @param {import('discord.js').GuildChannel} channel
 */
async function handleChannelCreate(channel) {
  if (!channel?.guildId || channel.type !== ChannelType.GuildText) return;

  const restored = await resolvePendingOnChannelCreate(channel.guildId, channel.id, channel.name);
  if (restored.length === 0) return;

  log.info(
    `Salon #${channel.name} (${channel.id}) recréé sur ${channel.guild.name} — bloc(s) réactivé(s) : ${restored.join(', ')}`,
  );

  for (const type of restored) {
    try {
      await channel.send(
        `✅ Le salon des messages **${TYPE_LABELS[type]}** (#${channel.name}) a été remplacé et est de nouveau actif !`,
      );
    } catch (err) {
      log.warn(`Impossible d'envoyer la confirmation de réactivation dans #${channel.name} : ${err.message}`);
    }
  }
}

module.exports = {
  buildAirportMessagePayload,
  handleMemberEvent,
  handleChannelDelete,
  handleChannelCreate,
};
