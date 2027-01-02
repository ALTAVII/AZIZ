// ============================================================
// music — Musique en vocal (/musique)
//
//   demande → morceau SoundCloud → ffmpeg → Opus → salon vocal
//
// Une seule session par serveur, jamais en même temps qu'une discussion (« @Aziz viens ») :
// en musique, le bot est en casque serveur et n'écoute personne. Discord garde ce casque après
// le départ du bot : il faut l'enlever AVANT de quitter le salon, c'est impossible ensuite.
// ============================================================

const { spawn } = require('child_process');
const {
  AudioPlayerStatus,
  NoSubscriberBehavior,
  StreamType,
  VoiceConnectionStatus,
  createAudioPlayer,
  createAudioResource,
  entersState,
  joinVoiceChannel,
} = require('@discordjs/voice');
const ffmpegPath = require('@ffmpeg-installer/ffmpeg').path;
const { createLogger } = require('../../logger');
const { findTrack, getStreamUrl } = require('./search');

const log = createLogger('musique');

const JOIN_TIMEOUT_MS = 20_000;
const RECONNECT_TIMEOUT_MS = 5_000;
const IDLE_LEAVE_MS = 3 * 60_000;
const MAX_QUEUE = 100;
const MIN_PLAYED_MS = 500;
// Trames de 20 ms : tolère 5 s de réseau lent avant de considérer le morceau terminé
const MAX_MISSED_FRAMES = 250;

/** @type {Map<string, MusicSession>} ID du serveur → session */
const sessions = new Map();

/** Met ou enlève le casque serveur du bot. @returns {Promise<boolean>} réussi */
async function setServerDeaf(guild, deaf) {
  try {
    await guild.members.me.voice.setDeaf(deaf, deaf ? 'Mode musique' : 'Fin du mode musique');
    return true;
  } catch (err) {
    log.warn(`Casque serveur impossible à ${deaf ? 'mettre' : 'enlever'} sur ${guild.name} : ${err.message}`);
    return false;
  }
}

/** Convertit le flux en Opus. Les arguments sont passés sans shell. */
function startFfmpeg(url) {
  const args = ['-hide_banner', '-loglevel', 'error', '-i', url, '-vn', '-c:a', 'libopus', '-b:a', '96k'];
  args.push('-ar', '48000', '-ac', '2', '-f', 'opus', 'pipe:1');
  const child = spawn(ffmpegPath, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  child.on('error', (err) => {
    log.error('ffmpeg ne démarre pas :', err);
    child.stdout.destroy();
  });
  // Les adresses des flux sont signées : pas dans les logs
  child.stderr.on('data', (data) =>
    log.debug(
      `ffmpeg : ${String(data)
        .replace(/https?:\S+/g, '<flux>')
        .trim()}`,
    ),
  );
  return child;
}

/** Prévient `panel` (voir panel.js) : 'changed', 'unavailable' (la demande), 'stopped' (la raison). */
class MusicSession {
  /**
   * @param {import('discord.js').VoiceChannel} channel
   * @param {import('./panel').Panel} panel
   */
  constructor(channel, panel) {
    this.guild = channel.guild;
    this.channelId = channel.id;
    this.panel = panel;
    panel.session = this;
    this.queue = [];
    /** @type {{ request: object, track: object } | null} */
    this.current = null;
    this.stopped = false;
    this.deafened = false;
    this.skipped = false;
    this.loading = false;
    this.ffmpeg = null;
    this.idleTimer = null;
    this.player = createAudioPlayer({
      behaviors: { maxMissedFrames: MAX_MISSED_FRAMES, noSubscriber: NoSubscriberBehavior.Pause },
    });
    // Une erreur est suivie de l'état Idle, qui passe au morceau suivant
    this.player.on('error', (err) => log.warn(`Lecture interrompue : ${err.message}`));
    this.player.on(AudioPlayerStatus.Idle, (oldState) => {
      // Flux refusé ou vide : rien n'a été entendu
      const silent = !this.skipped && oldState.resource?.playbackDuration < MIN_PLAYED_MS;
      if (silent && this.current) this.panel.handle('unavailable', this.current.request);
      this.skipped = false;
      this.#playNext();
    });
  }

  async start() {
    this.connection = joinVoiceChannel({
      channelId: this.channelId,
      guildId: this.guild.id,
      adapterCreator: this.guild.voiceAdapterCreator,
      selfDeaf: true, // n'entend personne, même sans la permission pour le casque serveur
      selfMute: false,
    });
    this.connection.on('error', (err) => log.error('Erreur de connexion vocale :', err));
    this.connection.on(VoiceConnectionStatus.Disconnected, () => this.#handleDisconnect());
    await entersState(this.connection, VoiceConnectionStatus.Ready, JOIN_TIMEOUT_MS);
    if (this.stopped) throw new Error('Musique arrêtée pendant la connexion');
    this.connection.subscribe(this.player);
    this.deafened = await setServerDeaf(this.guild, true);
    // Une demande a pu arriver pendant la connexion
    if (!this.current && !this.loading) this.#waitForMusic();
  }

  get isPaused() {
    return this.player.state.status === AudioPlayerStatus.Paused;
  }

  /**
   * Ajoute des morceaux à la file et lance la lecture si rien ne joue.
   * @returns {number} nombre de morceaux ajoutés (la file est limitée)
   */
  add(requests) {
    const added = requests.slice(0, MAX_QUEUE - this.queue.length);
    this.queue.push(...added);
    if (!this.current && !this.loading) this.#playNext();
    else this.panel.handle('changed');
    return added.length;
  }

  togglePause() {
    if (!this.current) return;
    if (this.isPaused) this.player.unpause();
    else this.player.pause();
    this.panel.handle('changed');
  }

  /** Mélange les prochains morceaux. */
  shuffle() {
    for (let i = this.queue.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [this.queue[i], this.queue[j]] = [this.queue[j], this.queue[i]];
    }
    this.panel.handle('changed');
  }

  /** Passe au morceau suivant. @returns {boolean} un morceau était en cours */
  skip() {
    if (!this.current) return false;
    this.skipped = true;
    return this.player.stop(true);
  }

  async #playNext() {
    if (this.stopped || this.loading) return;
    this.#killFfmpeg();
    this.current = null;
    clearTimeout(this.idleTimer);
    this.loading = true;
    try {
      while (this.queue.length && !this.stopped) {
        const request = this.queue.shift();
        if (await this.#play(request)) return;
        if (!this.stopped) this.panel.handle('unavailable', request);
      }
    } finally {
      this.loading = false;
    }
    if (this.stopped) return;
    this.#waitForMusic();
    this.panel.handle('changed');
  }

  #waitForMusic() {
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => this.stop('idle'), IDLE_LEAVE_MS);
  }

  /** @returns {Promise<boolean>} la lecture a commencé */
  async #play(request) {
    try {
      const track = await findTrack(request);
      if (!track) return false;
      const url = await getStreamUrl(track);
      if (this.stopped) return false;
      this.ffmpeg = startFfmpeg(url);
      this.current = { request, track };
      this.player.play(createAudioResource(this.ffmpeg.stdout, { inputType: StreamType.OggOpus }));
      this.panel.handle('changed');
      return true;
    } catch (err) {
      log.warn(`Morceau impossible à jouer (${request.title}) : ${err.message}`);
      return false;
    }
  }

  #killFfmpeg() {
    this.ffmpeg?.kill();
    this.ffmpeg = null;
  }

  async #handleDisconnect() {
    if (this.stopped) return;
    try {
      // Déplacé de salon ou coupure brève : la connexion repart d'elle-même
      await Promise.race([
        entersState(this.connection, VoiceConnectionStatus.Signalling, RECONNECT_TIMEOUT_MS),
        entersState(this.connection, VoiceConnectionStatus.Connecting, RECONNECT_TIMEOUT_MS),
      ]);
    } catch {
      this.stop();
    }
  }

  /** Coupe la musique, enlève le casque serveur puis quitte le salon. */
  async stop(reason) {
    if (this.stopped) return;
    this.stopped = true;
    clearTimeout(this.idleTimer);
    this.queue = [];
    this.current = null;
    this.player.stop(true);
    this.#killFfmpeg();
    this.panel.handle('stopped', reason);

    // La session reste enregistrée jusqu'au départ : rien d'autre ne peut prendre le vocal entre-temps
    const voice = this.guild.members.me?.voice;
    if (voice?.channelId && (this.deafened || voice.serverDeaf)) await setServerDeaf(this.guild, false);
    if (this.connection && this.connection.state.status !== VoiceConnectionStatus.Destroyed) this.connection.destroy();
    if (sessions.get(this.guild.id) === this) sessions.delete(this.guild.id);
    log.info(`Musique terminée sur ${this.guild.name}`);
  }
}

/** @param {string} guildId */
const getSession = (guildId) => sessions.get(guildId);

/**
 * Rejoint le salon en casque serveur. Rejette (et quitte le salon) en cas d'échec.
 * @param {import('discord.js').VoiceChannel} channel
 * @param {import('./panel').Panel} panel
 * @returns {Promise<MusicSession>}
 */
async function startSession(channel, panel) {
  const session = new MusicSession(channel, panel);
  // Enregistrée avant la connexion : deux demandes simultanées ne créent pas deux sessions
  sessions.set(channel.guild.id, session);
  try {
    await session.start();
    log.info(`Musique lancée dans ${channel.name} (${channel.guild.name})`);
    return session;
  } catch (err) {
    await session.stop();
    throw err;
  }
}

/** Suit les déplacements : le bot part quand il se retrouve seul ou qu'on le déconnecte. */
async function handleVoiceState(oldState, newState) {
  if (oldState.channelId === newState.channelId) return;
  const session = sessions.get(newState.guild.id);
  const isBot = newState.id === newState.client.user.id;

  if (!session) {
    // Sorti de force pendant la musique (ou redémarrage brutal) : il revient avec son ancien casque serveur
    if (isBot && !oldState.channelId && newState.serverDeaf) await setServerDeaf(newState.guild, false);
    return;
  }

  if (isBot) {
    if (!newState.channelId) return session.stop();
    session.channelId = newState.channelId;
    session.panel.handle('changed');
  }
  const members = newState.guild.channels.cache.get(session.channelId)?.members;
  if (members && !members.some((member) => !member.user.bot)) await session.stop();
}

const stopAll = () => Promise.all([...sessions.values()].map((session) => session.stop()));

module.exports = { MAX_QUEUE, getSession, startSession, handleVoiceState, stopAll };
