// ============================================================
// geminiLive.js — Client WebSocket de l'API Gemini Live
// Doc : https://ai.google.dev/gemini-api/docs/live-api/get-started-websocket
//
// Événements émis :
//   'audio' (Buffer PCM 24 kHz mono), 'interrupted', 'turnComplete',
//   'heard' et 'said' (transcriptions, si `transcribe` est activé), 'interim' (transcription provisoire),
//   'searched' (recherches Google faites pour la réponse),
//   'toolCall' ({ id, name, args }, à qui répondre avec sendToolResponse),
//   'reconnected' (connexion rétablie), 'closed' (connexion perdue définitivement)
// ============================================================

const { EventEmitter } = require('events');
const { createLogger } = require('../../logger');

const log = createLogger('gemini');

const ENDPOINT =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';
const SETUP_TIMEOUT_MS = 15_000;
const MAX_RETRIES = 3;
// Une connexion qui a tenu ce temps remet le compteur d'échecs à zéro
const STABLE_AFTER_MS = 30_000;

class GeminiLive extends EventEmitter {
  /**
   * @param {{ apiKey: string, model: string, voice: string, instructions: string, tools?: object[], search?: boolean, transcribe?: boolean, setup?: object, endpoint?: string, retryDelayMs?: number }} options
   */
  constructor({
    apiKey,
    model,
    voice,
    instructions,
    tools = [],
    search = false, // recherche Google
    transcribe = false,
    setup = null, // remplace toute la configuration de conversation
    endpoint = ENDPOINT,
    retryDelayMs = 1000,
  }) {
    super();
    this.options = { apiKey, model, voice, instructions, tools, search, transcribe, setup, endpoint, retryDelayMs };
    this.socket = null;
    this.pendingSocket = null;
    this.resumeHandle = null;
    this.failures = 0;
    this.reconnecting = false;
    this.closed = false;
  }

  get isOpen() {
    return this.socket?.readyState === WebSocket.OPEN;
  }

  /** Ouvre la session ; rejette si Gemini refuse la connexion (clé invalide, quota…). */
  async connect() {
    const socket = await this.#open();
    if (this.closed) {
      socket.close(1000);
      throw new Error('Session fermée pendant la connexion');
    }
  }

  #setupMessage() {
    const { model, voice, instructions, tools, search, transcribe, setup } = this.options;
    const allTools = [
      ...(tools.length > 0 ? [{ functionDeclarations: tools }] : []),
      ...(search ? [{ googleSearch: {} }] : []),
    ];
    if (setup) return { setup: { model: `models/${model}`, ...setup } };
    return {
      setup: {
        model: `models/${model}`,
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            languageCode: 'fr-FR',
            voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } },
          },
        },
        systemInstruction: { parts: [{ text: instructions }] },
        ...(allTools.length > 0 && { tools: allTools }),
        ...(transcribe && { inputAudioTranscription: {}, outputAudioTranscription: {} }),
        // Sans compression, une session audio est coupée au bout de 15 minutes
        contextWindowCompression: { slidingWindow: {} },
        sessionResumption: this.resumeHandle ? { handle: this.resumeHandle } : {},
      },
    };
  }

  /** @returns {Promise<WebSocket>} Résolue quand Gemini a accepté la configuration */
  #open() {
    return new Promise((resolve, reject) => {
      const { endpoint, apiKey } = this.options;
      const socket = new WebSocket(`${endpoint}?key=${encodeURIComponent(apiKey)}`);
      socket.binaryType = 'arraybuffer';
      this.pendingSocket = socket;
      let ready = false;

      const timer = setTimeout(() => {
        reject(new Error('Gemini ne répond pas'));
        socket.close();
      }, SETUP_TIMEOUT_MS);

      socket.addEventListener('open', () => socket.send(JSON.stringify(this.#setupMessage())));

      socket.addEventListener('message', ({ data }) => {
        let message;
        try {
          message = JSON.parse(typeof data === 'string' ? data : Buffer.from(data).toString('utf8'));
        } catch (err) {
          log.warn(`Message Gemini illisible : ${err.message}`);
          return;
        }

        if (message.setupComplete) {
          ready = true;
          clearTimeout(timer);
          this.pendingSocket = null;
          // Tout de suite, pas après l'await de connect() : d'autres messages peuvent suivre dans la foulée
          this.socket = socket;
          this.connectedAt = Date.now();
          resolve(socket);
          return;
        }
        // Une ancienne connexion déjà remplacée ne doit plus parler
        if (this.socket === socket) this.#handleMessage(message);
      });

      // L'événement 'close' suit toujours 'error' et porte la raison
      socket.addEventListener('error', (event) => log.debug(`Erreur WebSocket : ${event.message ?? 'inconnue'}`));

      socket.addEventListener('close', ({ code, reason }) => {
        clearTimeout(timer);
        if (!ready) {
          reject(new Error(`Connexion refusée par Gemini (code ${code}) : ${reason || 'sans raison'}`));
        } else if (this.socket === socket && !this.closed) {
          log.warn(`Connexion Gemini coupée (code ${code}) : ${reason || 'sans raison'}`);
          this.#reconnect();
        }
      });
    });
  }

  #handleMessage(message) {
    const update = message.sessionResumptionUpdate;
    if (update?.resumable && update.newHandle) this.resumeHandle = update.newHandle;

    const content = message.serverContent;
    if (content) {
      if (content.interimInputTranscription?.text) this.emit('interim', content.interimInputTranscription.text);
      if (content.inputTranscription?.text) this.emit('heard', content.inputTranscription.text);
      if (content.outputTranscription?.text) this.emit('said', content.outputTranscription.text);
      const queries = content.groundingMetadata?.webSearchQueries ?? [];
      if (queries.length > 0) this.emit('searched', queries);
      if (content.interrupted) this.emit('interrupted');
      for (const part of content.modelTurn?.parts ?? []) {
        if (part.inlineData?.data) this.emit('audio', Buffer.from(part.inlineData.data, 'base64'));
      }
      if (content.generationComplete || content.turnComplete) this.emit('turnComplete');
    }

    for (const call of message.toolCall?.functionCalls ?? []) this.emit('toolCall', call);

    // Google prévient avant de couper (≈ 1 h) : on rouvre tout de suite en gardant le fil
    if (message.goAway) this.#reconnect();
  }

  async #reconnect() {
    if (this.reconnecting || this.closed) return;
    this.reconnecting = true;

    if (Date.now() - this.connectedAt > STABLE_AFTER_MS) this.failures = 0;
    const previous = this.socket;
    this.socket = null;
    previous?.close(1000);
    this.emit('turnComplete');

    while (!this.closed && this.failures < MAX_RETRIES) {
      this.failures++;
      try {
        await new Promise((resolve) => setTimeout(resolve, this.options.retryDelayMs * (this.failures - 1)));
        if (this.closed) return;
        await this.connect();
        log.info('Session Gemini rétablie');
        this.reconnecting = false;
        this.emit('reconnected');
        return;
      } catch (err) {
        log.warn(`Reconnexion à Gemini échouée : ${err.message}`);
        // Le jeton de reprise a pu expirer : l'essai suivant repart d'une conversation neuve
        this.resumeHandle = null;
      }
    }

    this.reconnecting = false;
    if (!this.closed) {
      this.close();
      this.emit('closed');
    }
  }

  #send(message) {
    if (this.isOpen) this.socket.send(JSON.stringify(message));
  }

  #sendInput(realtimeInput) {
    this.#send({ realtimeInput });
  }

  /**
   * @param {{ id: string, name: string }} call Appel reçu par l'événement 'toolCall'
   * @param {object} response
   */
  sendToolResponse({ id, name }, response) {
    this.#send({ toolResponse: { functionResponses: [{ id, name, response }] } });
  }

  /** @param {Buffer} pcm PCM 16 bits, 16 kHz, mono */
  sendAudio(pcm) {
    this.#sendInput({ audio: { data: pcm.toString('base64'), mimeType: 'audio/pcm;rate=16000' } });
  }

  /** Signale que plus personne ne parle : Gemini répond sans attendre davantage. */
  endAudio() {
    this.#sendInput({ audioStreamEnd: true });
  }

  sendText(text) {
    this.#sendInput({ text });
  }

  /** Ajoute une information au contexte sans demander de réponse. */
  sendContext(text) {
    this.#send({ clientContent: { turns: [{ role: 'user', parts: [{ text }] }], turnComplete: false } });
  }

  close() {
    this.closed = true;
    this.pendingSocket?.close();
    this.socket?.close(1000);
    this.socket = null;
  }
}

module.exports = { GeminiLive };
