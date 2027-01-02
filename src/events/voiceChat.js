// ============================================================
// Discussion vocale : « @Aziz viens » / « @Aziz viens --rapport » / « @Aziz pars » / « @Aziz rapport »
// ============================================================

const { ChannelType, Events } = require('discord.js');
const { VOICE_REPORTS } = require('../config');
const music = require('../services/music');
const voiceChat = require('../services/voiceChat');
const { listReports } = require('../services/voiceChat/report');
const { canUse } = require('../utils/permissions');
const { createLogger } = require('../logger');

const log = createLogger('vocal');

const KEYWORDS = new Map([
  ['viens', 'join'],
  ['pars', 'leave'],
  ['rapport', 'report'],
]);

const AUTO_STOP_TEXT = {
  idle: '👋 Plus personne ne me parle, je quitte le vocal. Ping-moi avec `viens` si tu veux que je revienne.',
  gemini: "⚠️ J'ai perdu la connexion avec l'IA, je quitte le vocal. Réessaie dans un moment.",
};

/**
 * Reconnaît « @bot viens » : le bot doit être mentionné et le mot-clé doit être le premier mot
 * hors mentions (« @bot d'où tu viens ? » ne déclenche rien).
 * @param {string} content
 * @param {string[]} mentionIds ID du bot et de son rôle (Discord propose les deux à l'autocomplétion)
 * @returns {'join' | 'leave' | 'report' | null}
 */
function parseVoiceRequest(content, mentionIds) {
  const mentioned = [...content.matchAll(/<@[!&]?(\d+)>/g)].some(([, id]) => mentionIds.includes(id));
  if (!mentioned) return null;
  const firstWord = content.replace(/<@[!&]?\d+>/g, ' ').match(/[\p{L}\p{N}]+/u)?.[0];
  return KEYWORDS.get(firstWord?.toLowerCase()) ?? null;
}

/**
 * « @bot viens --rapport » : les échanges de ce vocal sont notés.
 * Les téléphones remplacent souvent « -- » par un tiret long.
 * @param {string} content
 */
const wantsReport = (content) => /viens\s*[-–—]*\s*rapport(?!\p{L})/iu.test(content);

const reply = (message, content) => message.reply({ content, allowedMentions: { parse: [], repliedUser: false } });

async function join(message) {
  const channel = message.member?.voice.channel;
  if (!channel) return reply(message, "❌ Va d'abord dans un salon vocal, et je te rejoins.");
  if (channel.type !== ChannelType.GuildVoice) return reply(message, '❌ Je ne peux pas discuter dans une conférence.');
  if (!voiceChat.isConfigured()) {
    log.warn('GEMINI_API_KEY absente : discussion vocale indisponible');
    return reply(message, "❌ La discussion vocale n'est pas encore configurée (clé Gemini manquante).");
  }

  const playing = music.getSession(message.guildId);
  if (playing) {
    return reply(
      message,
      `🎵 Je joue de la musique dans <#${playing.channelId}>, je n'entends personne. Arrête-la avec le bouton ⏹️ pour discuter.`,
    );
  }

  const current = voiceChat.getSession(message.guildId);
  if (current) {
    return reply(
      message,
      current.channelId === channel.id
        ? '🎙️ Je suis déjà là, parle-moi !'
        : `❌ Je discute déjà dans <#${current.channelId}>.`,
    );
  }
  if (!channel.joinable || !channel.speakable) {
    return reply(message, `❌ Je ne peux pas rejoindre <#${channel.id}> ou y parler (salon plein ou permissions).`);
  }

  // startSession réserve la place tout de suite : on l'appelle avant tout `await`
  const onAutoStop = (reason) => {
    message.channel.send(AUTO_STOP_TEXT[reason]).catch((err) => log.debug(`Message impossible : ${err.message}`));
  };
  const withReport = VOICE_REPORTS && wantsReport(message.content);
  const starting = voiceChat.startSession(channel, onAutoStop, { textChannel: message.channel, withReport });
  const [notice, start] = await Promise.allSettled([
    reply(message, `🎙️ Je me connecte au vocal.${withReport ? " Nos échanges sont notés pour m'améliorer." : ''}`),
    starting,
  ]);

  if (start.status === 'rejected') {
    log.error('Impossible de lancer la discussion vocale :', start.reason);
    const content = "❌ Je n'ai pas réussi à lancer la discussion vocale. Réessaie dans un moment.";
    if (notice.status === 'fulfilled') await notice.value.edit(content);
    else await reply(message, content);
  }
}

async function leave(message) {
  const session = voiceChat.getSession(message.guildId);
  if (!session) {
    return reply(
      message,
      music.getSession(message.guildId)
        ? '🎵 Je joue de la musique : arrête-moi avec le bouton ⏹️ du message de musique.'
        : '❌ Je ne suis pas en vocal.',
    );
  }
  if (message.member?.voice.channelId !== session.channelId) {
    return reply(message, `❌ Il faut être avec moi dans <#${session.channelId}> pour me faire partir.`);
  }
  session.stop();
  return reply(message, '👋 À plus !');
}

// Discord accepte 10 fichiers par message
const MAX_REPORTS = 10;

/** Envoie les rapports en privé : ils contiennent les paroles des membres. */
async function sendReports(message) {
  if (!canUse(message, 'admin')) return reply(message, '❌ Les rapports sont réservés aux admins.');
  const files = listReports(message.guildId).slice(-MAX_REPORTS);
  if (files.length === 0)
    return reply(message, '📭 Aucun rapport pour le moment. Fais-moi venir avec `viens --rapport` pour en avoir un.');
  try {
    await message.author.send({ content: '📝 Mes derniers vocaux, un fichier par discussion :', files });
  } catch (err) {
    log.warn(`Envoi du rapport impossible : ${err.message}`);
    return reply(message, "❌ Je n'arrive pas à t'écrire en privé. Autorise les messages privés de ce serveur.");
  }
  return reply(message, "📝 Je t'ai envoyé les rapports en privé.");
}

const ACTIONS = { join, leave, report: sendReports };

async function handleMessage(message) {
  if (message.author?.bot || !message.inGuild()) return;

  const botRoleId = message.guild.members.me?.roles.botRole?.id;
  const action = parseVoiceRequest(message.content, [message.client.user.id, botRoleId].filter(Boolean));
  if (!action) return;

  try {
    await ACTIONS[action](message);
  } catch (err) {
    log.error('Erreur de la discussion vocale :', err);
  }
}

module.exports = [
  { name: Events.MessageCreate, execute: handleMessage },
  { name: Events.VoiceStateUpdate, execute: voiceChat.handleVoiceState },
];
module.exports.parseVoiceRequest = parseVoiceRequest;
module.exports.wantsReport = wantsReport;
