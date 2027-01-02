const {
  ActionRowBuilder,
  ChannelType,
  MessageFlags,
  ModalBuilder,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require('discord.js');
const music = require('../../services/music');
const { Panel, buildPanel, formatDuration, requestLabel, shorten } = require('../../services/music/panel');
const {
  MusicError,
  findVersions,
  getTrack,
  isLink,
  resolveLink,
  searchTracks,
} = require('../../services/music/search');
const voiceChat = require('../../services/voiceChat');
const { createLogger } = require('../../logger');

const log = createLogger('musique');

const CHOICES = 5;
const SUGGESTIONS = 10;
const MIN_SUGGEST_LENGTH = 3;
const MAX_INPUT = 300;
// Une suggestion choisie pendant la saisie est envoyée sous cette forme : « morceau:<ID SoundCloud> »
const PICKED = /^morceau:(\d+)$/;
const GONE = '❌ Je ne suis plus en vocal. Écris `/musique` pour me faire revenir.';
const NOT_FOUND = '❌ Je n’ai trouvé aucune version jouable sur SoundCloud. Essaie avec le titre et l’artiste.';

const refuse = (interaction, content) => interaction.reply({ content, flags: MessageFlags.Ephemeral });
const edit = (interaction, content) =>
  interaction.editReply({ content, components: [], allowedMentions: { parse: [] } });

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

/** @returns {string | null} ce qui empêche cette personne de contrôler la musique */
function controlProblem(interaction, session) {
  if (!session || session.stopped) return GONE;
  if (interaction.member.voice?.channelId !== session.channelId) {
    return `❌ Il faut être avec moi dans <#${session.channelId}>.`;
  }
  return null;
}

/** Message à afficher quand une recherche échoue. */
function searchError(err) {
  if (err instanceof MusicError) return `❌ ${err.message}`;
  log.error('Recherche impossible :', err);
  return "❌ La recherche n'a pas marché. Réessaie dans un moment.";
}

const toRequest = (track) => ({ title: track.title, artist: track.user?.username, track });

/** Morceaux demandés avec `/musique titre:…` : suggestion choisie, lien, ou meilleur résultat. */
async function findRequests(input) {
  const picked = input.match(PICKED)?.[1];
  if (picked) return { name: null, requests: [toRequest(await getTrack(picked))] };
  if (isLink(input)) return resolveLink(input);
  const [best] = await searchTracks(input, 1);
  if (!best) throw new MusicError(NOT_FOUND.slice(2));
  return { name: null, requests: [toRequest(best)] };
}

/** Ajoute à la file au nom de la personne. @returns {string} le résultat, à afficher */
function addRequests(session, { name, requests }, userId) {
  const added = session.add(requests.map((request) => ({ ...request, requestedBy: userId })));
  if (!added) return `❌ La file est pleine (${music.MAX_QUEUE} morceaux).`;
  if (requests.length === 1) return `🎵 Ajouté : **${requestLabel(requests[0])}**`;
  const cut = added < requests.length ? ` La file est limitée à ${music.MAX_QUEUE} morceaux.` : '';
  return `🎵 Ajouté : **${requestLabel({ title: name ?? 'Playlist' })}** (${added} morceaux).${cut}`;
}

async function execute(interaction) {
  const channel = interaction.member.voice?.channel;
  const problem = joinProblem(interaction, channel);
  if (problem) return refuse(interaction, problem);

  const input = interaction.options.getString('titre')?.trim();
  // Le panneau est déjà affiché : pas besoin d'un deuxième message public pour un ajout
  const isAddition = Boolean(input && music.getSession(interaction.guildId));
  await interaction.deferReply(isAddition ? { flags: MessageFlags.Ephemeral } : {});

  let found = null;
  if (input) {
    try {
      found = await findRequests(input);
    } catch (err) {
      return edit(interaction, searchError(err));
    }
    // La recherche a pris du temps : la situation a pu changer
    const problemNow = joinProblem(interaction, channel);
    if (problemNow) return edit(interaction, problemNow);
  }

  let session = music.getSession(interaction.guildId);
  if (!session) {
    try {
      session = await music.startSession(channel, new Panel());
    } catch (err) {
      log.error('Impossible de rejoindre le vocal :', err);
      return edit(interaction, "❌ Je n'ai pas réussi à rejoindre le vocal. Réessaie dans un moment.");
    }
  }

  const result = found && addRequests(session, found, interaction.user.id);
  if (isAddition) return edit(interaction, result);
  return session.panel.attach(await interaction.editReply(buildPanel(session)));
}

/** Suggestions pendant la saisie du titre. Discord n'attend que 3 s et ignore les réponses tardives. */
async function autocomplete(interaction) {
  const input = interaction.options.getFocused().trim();
  let choices = [];
  if (input.length >= MIN_SUGGEST_LENGTH) {
    try {
      const versions = await findVersions(input, SUGGESTIONS);
      choices = (versions?.tracks ?? []).map((track) => {
        const end = ` — ${shorten(track.user?.username ?? '?', 25)} (${formatDuration(track.duration)})`;
        return { name: shorten(track.title, 100 - end.length) + end, value: `morceau:${track.id}` };
      });
    } catch (err) {
      log.debug(`Suggestions impossibles : ${err.message}`);
    }
  }
  await interaction.respond(choices).catch((err) => log.debug(`Suggestions refusées : ${err.message}`));
}

const searchModal = () =>
  new ModalBuilder()
    .setCustomId('musique-recherche-all')
    .setTitle('Choisir une musique')
    .addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('titre')
          .setLabel('Titre, ou lien Spotify / SoundCloud')
          .setPlaceholder('PNL Au DD')
          .setStyle(TextInputStyle.Short)
          .setMaxLength(MAX_INPUT)
          .setRequired(true),
      ),
    );

/** Écart avec la durée de l'original, donnée par Spotify : il trahit une version accélérée ou ralentie. */
function durationGap(track, { durationMs }) {
  if (!durationMs) return '';
  const seconds = Math.round((track.duration - durationMs) / 1000);
  if (Math.abs(seconds) <= 2) return ' · ✅ même durée';
  return ` · ⚠️ ${Math.abs(seconds)} s de ${seconds < 0 ? 'moins' : 'plus'}`;
}

const choiceMenu = (tracks, request) =>
  new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId('musique-choix-all')
      .setPlaceholder('Choisis la bonne version')
      .addOptions(
        tracks.map((track) => ({
          label: shorten(track.title, 100),
          description: `${shorten(track.user?.username ?? '?', 50)} · ${formatDuration(track.duration)}${durationGap(track, request)}`,
          value: String(track.id),
        })),
      ),
  );

/** Boutons du panneau. */
async function onButton(interaction, action) {
  const session = music.getSession(interaction.guildId);
  const problem = controlProblem(interaction, session);
  if (problem) return refuse(interaction, problem);
  if (action === 'choisir') return interaction.showModal(searchModal());

  await interaction.deferUpdate();
  if (action === 'pause') session.togglePause();
  else if (action === 'passer') session.skip();
  else if (action === 'melanger') session.shuffle();
  else if (action === 'stop') await session.stop();
}

/** Fenêtre de saisie : on propose plusieurs versions d'un morceau ; une playlist ou un lien SoundCloud est ajouté directement. */
async function onSearch(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const input = interaction.fields.getTextInputValue('titre').trim();
  try {
    const versions = await findVersions(input, CHOICES);
    if (versions) {
      const { request, tracks } = versions;
      if (!tracks.length) return edit(interaction, NOT_FOUND);
      // Spotify donne la durée de l'original : elle aide à reconnaître la bonne version
      const original = request.durationMs
        ? ` Sur Spotify : **${requestLabel(request)}** (${formatDuration(request.durationMs)})`
        : '';
      return interaction.editReply({ content: `🔎 Laquelle ?${original}`, components: [choiceMenu(tracks, request)] });
    }
    const found = await resolveLink(input);
    const session = music.getSession(interaction.guildId);
    return edit(interaction, controlProblem(interaction, session) ?? addRequests(session, found, interaction.user.id));
  } catch (err) {
    return edit(interaction, searchError(err));
  }
}

async function onChoice(interaction) {
  await interaction.deferUpdate();
  try {
    const track = await getTrack(interaction.values[0]);
    const session = music.getSession(interaction.guildId);
    const problem = controlProblem(interaction, session);
    if (problem) return edit(interaction, problem);
    return edit(interaction, addRequests(session, { requests: [toRequest(track)] }, interaction.user.id));
  } catch (err) {
    return edit(interaction, searchError(err));
  }
}

// /musique — Aziz rejoint le vocal et envoie un panneau pour choisir la musique
module.exports = {
  data: new SlashCommandBuilder()
    .setName('musique')
    .setDescription('Fait venir Aziz dans ton vocal pour écouter de la musique')
    .addStringOption((option) =>
      option
        .setName('titre')
        .setDescription('Facultatif : un titre, ou un lien Spotify ou SoundCloud')
        .setMaxLength(MAX_INPUT)
        .setAutocomplete(true),
    ),
  execute,
  autocomplete,
  buttons: { musique: onButton },
  forms: { musique: (interaction, type) => (type === 'recherche' ? onSearch(interaction) : onChoice(interaction)) },
};
