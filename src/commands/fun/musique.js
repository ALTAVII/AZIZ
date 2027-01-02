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
const { verifyVersions } = require('../../services/music/verify');
const voiceChat = require('../../services/voiceChat');
const { createLogger } = require('../../logger');

const log = createLogger('musique');

const CHOICES = 5;
// Versions écoutées pour un lien Spotify : la bonne n'est pas toujours dans les premières
const CHECKED = 8;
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
  const versions = isLink(input) ? await findVersions(input, CHECKED) : null;
  if (versions) {
    const [first] = await verifyVersions(versions.tracks, versions.request.previewUrl);
    if (!first) throw new MusicError(NOT_FOUND.slice(2));
    return { name: null, requests: [toRequest(first.track)] };
  }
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
  // Pas pour un lien : écouter les versions prend plus de 3 s, c'est fait à l'envoi
  if (input.length >= MIN_SUGGEST_LENGTH && !isLink(input)) {
    try {
      const tracks = await searchTracks(input, SUGGESTIONS);
      choices = tracks.map((track) => {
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

/** Ce qu'on sait d'une version, comparée à l'original de Spotify. */
function versionNote({ track, check }, { durationMs, previewUrl }) {
  if (check.status === 'original') return ' · ✅ vérifié';
  if (check.status === 'altered') {
    const percent = Math.round(Math.abs(check.speed - 1) * 100);
    return check.speed > 1 ? ` · ⏩ accéléré de ${percent} %` : ` · ⏪ ralenti de ${percent} %`;
  }
  if (check.status === 'close') return ' · ❔ pas sûr';
  if (check.status === 'other') return " · ❌ pas l'original";
  if (previewUrl) return ' · ❔ non vérifié';
  if (!durationMs) return '';
  const seconds = Math.round((track.duration - durationMs) / 1000);
  return Math.abs(seconds) <= 2 ? ' · même durée' : ` · ${Math.abs(seconds)} s de ${seconds < 0 ? 'moins' : 'plus'}`;
}

const choiceMenu = (versions, request) =>
  new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId('musique-choix-all')
      .setPlaceholder('Choisis la bonne version')
      .addOptions(
        versions.map((version) => {
          const { track } = version;
          const uploader = shorten(track.user?.username ?? '?', 50);
          return {
            label: shorten(track.title, 100),
            description: `${uploader} · ${formatDuration(track.duration)}${versionNote(version, request)}`,
            value: String(track.id),
          };
        }),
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
    const found = await findVersions(input, isLink(input) ? CHECKED : CHOICES);
    if (found) {
      const { request, tracks } = found;
      if (!tracks.length) return edit(interaction, NOT_FOUND);
      let content = '🔎 Laquelle ?';
      if (request.previewUrl) await edit(interaction, "👂 J'écoute les versions trouvées, quelques secondes…");
      const versions = (await verifyVersions(tracks, request.previewUrl)).slice(0, CHOICES);
      if (request.durationMs) {
        content += ` Sur Spotify : **${requestLabel(request)}** (${formatDuration(request.durationMs)})`;
        const isMissing = request.previewUrl && versions.every(({ check }) => check.status === 'other');
        if (isMissing) content += "\n⚠️ L'original n'est pas sur SoundCloud, il n'y a que d'autres versions.";
      }
      return interaction.editReply({ content, components: [choiceMenu(versions, request)] });
    }
    const link = await resolveLink(input);
    const session = music.getSession(interaction.guildId);
    return edit(interaction, controlProblem(interaction, session) ?? addRequests(session, link, interaction.user.id));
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
