// ============================================================
// Discussion vocale : « @Aziz viens » / « @Aziz pars »
// ============================================================

const { ChannelType, Events } = require('discord.js');
const voiceChat = require('../services/voiceChat');
const { createLogger } = require('../logger');

const log = createLogger('vocal');

const KEYWORDS = new Map([
  ['viens', 'join'],
  ['pars', 'leave'],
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
 * @returns {'join' | 'leave' | null}
 */
function parseVoiceRequest(content, mentionIds) {
  const mentioned = [...content.matchAll(/<@[!&]?(\d+)>/g)].some(([, id]) => mentionIds.includes(id));
  if (!mentioned) return null;
  const firstWord = content.replace(/<@[!&]?\d+>/g, ' ').match(/[\p{L}\p{N}]+/u)?.[0];
  return KEYWORDS.get(firstWord?.toLowerCase()) ?? null;
}

const reply = (message, content) => message.reply({ content, allowedMentions: { parse: [], repliedUser: false } });

async function join(message) {
  const channel = message.member?.voice.channel;
  if (!channel) return reply(message, "❌ Va d'abord dans un salon vocal, et je te rejoins.");
  if (channel.type !== ChannelType.GuildVoice) return reply(message, '❌ Je ne peux pas discuter dans une conférence.');
  if (!voiceChat.isConfigured()) {
    log.warn('GEMINI_API_KEY absente : discussion vocale indisponible');
    return reply(message, "❌ La discussion vocale n'est pas encore configurée (clé Gemini manquante).");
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
  const starting = voiceChat.startSession(channel, (reason) => {
    message.channel.send(AUTO_STOP_TEXT[reason]).catch((err) => log.debug(`Message impossible : ${err.message}`));
  });
  const [notice, start] = await Promise.allSettled([
    reply(
      message,
      `🎙️ J'arrive dans <#${channel.id}> ! Commencez par « Aziz » pour me parler (« Aziz, est-ce que tu peux… »), et \`@${message.client.user.username} pars\` pour me faire partir.\n` +
        '-# Tant que je suis là, les voix du salon sont envoyées à Google Gemini pour que je puisse répondre.',
    ),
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
  if (!session) return reply(message, '❌ Je ne suis pas en vocal.');
  if (message.member?.voice.channelId !== session.channelId) {
    return reply(message, `❌ Il faut être avec moi dans <#${session.channelId}> pour me faire partir.`);
  }
  session.stop();
  return reply(message, '👋 À plus !');
}

async function handleMessage(message) {
  if (message.author?.bot || !message.inGuild()) return;

  const botRoleId = message.guild.members.me?.roles.botRole?.id;
  const action = parseVoiceRequest(message.content, [message.client.user.id, botRoleId].filter(Boolean));
  if (!action) return;

  try {
    await (action === 'join' ? join(message) : leave(message));
  } catch (err) {
    log.error('Erreur de la discussion vocale :', err);
  }
}

module.exports = [
  { name: Events.MessageCreate, execute: handleMessage },
  { name: Events.VoiceStateUpdate, execute: voiceChat.handleVoiceState },
];
module.exports.parseVoiceRequest = parseVoiceRequest;
