const { ChannelType, MessageFlags, SlashCommandBuilder, escapeMarkdown } = require('discord.js');
const music = require('../../services/music');
const { MusicError, resolveInput } = require('../../services/music/search');
const voiceChat = require('../../services/voiceChat');
const { createLogger } = require('../../logger');

const log = createLogger('musique');

const QUEUE_SHOWN = 10;
const TITLE_LIMIT = 80;
const NO_PINGS = { parse: [] };

/** Titre affichable : raccourci et sans mise en forme Discord. */
function label({ title, artist }) {
  const text = artist ? `${title} — ${artist}` : title;
  return escapeMarkdown(text.length > TITLE_LIMIT ? `${text.slice(0, TITLE_LIMIT - 1)}…` : text);
}

const trackLabel = (track) => `**${label({ title: track.title, artist: track.user?.username })}**`;

function duration(ms) {
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

const refuse = (interaction, content) => interaction.reply({ content, flags: MessageFlags.Ephemeral });

/** Prévient dans le salon écrit où la musique a été lancée. */
function createNotifier(channel) {
  return (event, track, request) => {
    const content = {
      playing: () => `▶️ ${trackLabel(track)} (${duration(track.duration)})\n<${track.permalink_url}>`,
      unavailable: () => `⏭️ Je n'ai pas pu jouer **${label(request)}**, désolé.`,
      idle: () => '👋 Plus de musique dans la file, je quitte le vocal.',
    }[event]();
    channel
      ?.send({ content, allowedMentions: NO_PINGS })
      .catch((err) => log.debug(`Message impossible : ${err.message}`));
  };
}

/** @returns {string | null} ce qui empêche de lancer de la musique dans ce salon */
function joinProblem(interaction, channel) {
  if (!channel) return "❌ Va d'abord dans un salon vocal, et je te rejoins.";
  if (channel.type !== ChannelType.GuildVoice) return '❌ Je ne peux pas jouer de musique dans une conférence.';

  const talking = voiceChat.getSession(interaction.guildId);
  if (talking) {
    return `❌ Je suis en pleine discussion dans <#${talking.channelId}>. Écris \`@Aziz pars\`, puis relance la musique.`;
  }
  const session = music.getSession(interaction.guildId);
  if (session?.stopped) return '⏳ Je suis en train de quitter le vocal, réessaie dans un instant.';
  if (session && session.channelId !== channel.id) return `❌ Je joue déjà dans <#${session.channelId}>.`;
  if (!session && (!channel.joinable || !channel.speakable)) {
    return `❌ Je ne peux pas rejoindre <#${channel.id}> ou y parler (salon plein ou permissions).`;
  }
  return null;
}

async function play(interaction) {
  const channel = interaction.member.voice?.channel;
  const problem = joinProblem(interaction, channel);
  if (problem) return refuse(interaction, problem);

  await interaction.deferReply();
  const edit = (content) => interaction.editReply({ content, allowedMentions: NO_PINGS });

  let found;
  try {
    found = await resolveInput(interaction.options.getString('recherche', true));
  } catch (err) {
    if (err instanceof MusicError) return edit(`❌ ${err.message}`);
    log.error('Recherche impossible :', err);
    return edit("❌ La recherche n'a pas marché. Réessaie dans un moment.");
  }

  // La recherche a pris du temps : la situation a pu changer
  const problemNow = joinProblem(interaction, channel);
  if (problemNow) return edit(problemNow);

  let session = music.getSession(interaction.guildId);
  let warning = '';
  if (!session) {
    try {
      const started = await music.startSession(channel, createNotifier(interaction.channel));
      session = started.session;
      if (!started.deafened) {
        warning = "\n⚠️ Je n'ai pas pu me mettre en casque serveur : donne-moi « Mettre en sourdine des membres ».";
      }
    } catch (err) {
      log.error('Impossible de rejoindre le vocal :', err);
      return edit("❌ Je n'ai pas réussi à rejoindre le vocal. Réessaie dans un moment.");
    }
  }

  const added = session.add(found.requests);
  if (!added) return edit(`❌ La file est pleine (${music.MAX_QUEUE} morceaux).`);
  const what =
    found.requests.length === 1
      ? trackLabel(found.requests[0].track)
      : `**${label({ title: found.name ?? 'Playlist' })}** (${added} morceaux)`;
  const cut = added < found.requests.length ? `\nLa file est limitée à ${music.MAX_QUEUE} morceaux.` : '';
  return edit(`🎵 Ajouté : ${what}${cut}${warning}`);
}

const ACTIONS = {
  pause: (session) => (session.pause() ? '⏸️ Musique en pause.' : '❌ Rien à mettre en pause.'),
  reprendre: (session) => (session.resume() ? '▶️ La musique reprend.' : "❌ La musique n'est pas en pause."),
  passer: (session) => (session.skip() ? '⏭️ Morceau passé.' : '❌ Rien à passer.'),
  stop: async (session) => {
    await session.stop();
    return '⏹️ Musique arrêtée, à plus !';
  },
};

function showQueue(interaction, session) {
  const now = session.current;
  const lines = [now ? `${session.isPaused ? '⏸️' : '▶️'} ${trackLabel(now.track)}` : '▶️ Rien en ce moment'];
  session.queue.slice(0, QUEUE_SHOWN).forEach((request, i) => lines.push(`${i + 1}. ${label(request)}`));
  if (session.queue.length > QUEUE_SHOWN) lines.push(`… et ${session.queue.length - QUEUE_SHOWN} de plus`);
  return interaction.reply({ content: lines.join('\n'), flags: MessageFlags.Ephemeral });
}

// /musique — Joue de la musique en vocal (Spotify, SoundCloud ou un titre)
module.exports = {
  data: new SlashCommandBuilder()
    .setName('musique')
    .setDescription('Joue de la musique dans ton salon vocal')
    .addSubcommand((sub) =>
      sub
        .setName('jouer')
        .setDescription('Joue un morceau, ou l’ajoute à la file')
        .addStringOption((option) =>
          option
            .setName('recherche')
            .setDescription('Un titre, ou un lien Spotify ou SoundCloud (morceau, album, playlist)')
            .setMaxLength(300)
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) => sub.setName('pause').setDescription('Met la musique en pause'))
    .addSubcommand((sub) => sub.setName('reprendre').setDescription('Reprend la musique'))
    .addSubcommand((sub) => sub.setName('passer').setDescription('Passe au morceau suivant'))
    .addSubcommand((sub) => sub.setName('file').setDescription('Affiche les prochains morceaux'))
    .addSubcommand((sub) => sub.setName('stop').setDescription('Arrête la musique et fait partir Aziz')),

  async execute(interaction) {
    const action = interaction.options.getSubcommand();
    if (action === 'jouer') return play(interaction);

    const session = music.getSession(interaction.guildId);
    if (!session || session.stopped) return refuse(interaction, '❌ Je ne joue pas de musique en ce moment.');
    if (action === 'file') return showQueue(interaction, session);
    if (interaction.member.voice?.channelId !== session.channelId) {
      return refuse(interaction, `❌ Il faut être avec moi dans <#${session.channelId}>.`);
    }
    // Quitter le vocal demande un aller-retour avec Discord : on répond d'abord
    await interaction.deferReply();
    return interaction.editReply({ content: await ACTIONS[action](session) });
  },
};
