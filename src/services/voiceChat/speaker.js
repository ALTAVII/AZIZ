// ============================================================
// speaker.js — Fait parler le bot dans le salon à partir de l'audio de Gemini
// Une réponse de Gemini = un flux ; les réponses suivantes attendent leur tour.
// ============================================================

const { PassThrough } = require('stream');
const { AudioPlayerStatus, StreamType, createAudioPlayer, createAudioResource } = require('@discordjs/voice');
const { OutputResampler } = require('./audio');

// Trames de 20 ms : tolère 5 s de réseau lent avant de considérer la réponse terminée
const MAX_MISSED_FRAMES = 250;

class Speaker {
  /** @param {(err: Error) => void} onError */
  constructor(onError) {
    this.player = createAudioPlayer({ behaviors: { maxMissedFrames: MAX_MISSED_FRAMES } });
    this.queue = [];
    this.current = null;
    this.player.on('error', onError);
    this.player.on(AudioPlayerStatus.Idle, () => this.#playNext());
  }

  get isSpeaking() {
    return this.player.state.status !== AudioPlayerStatus.Idle;
  }

  /** @param {Buffer} pcm PCM 16 bits, 24 kHz, mono */
  write(pcm) {
    if (!this.current) {
      const stream = new PassThrough();
      this.current = { stream, resampler: new OutputResampler() };
      this.queue.push(stream);
      if (!this.isSpeaking) this.#playNext();
    }
    this.current.stream.write(this.current.resampler.convert(pcm));
  }

  /** Fin de la réponse en cours : le reste du flux est joué jusqu'au bout. */
  endTurn() {
    this.current?.stream.end();
    this.current = null;
  }

  /** Coupe la parole au bot. */
  stop() {
    this.queue = [];
    this.endTurn();
    this.player.stop(true);
  }

  #playNext() {
    const stream = this.queue.shift();
    if (stream) this.player.play(createAudioResource(stream, { inputType: StreamType.Raw }));
  }
}

module.exports = { Speaker };
