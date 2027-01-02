// ============================================================
// wakeGate.js — Ne laisse passer la voix du bot que si on a dit son nom
//
// Gemini répond parfois sans avoir été appelé, malgré ses consignes. Sa voix est donc
// retenue ici tant que la transcription ne contient pas « Aziz ». Elle peut arriver
// après le début de la réponse : on attend un peu avant de jeter celle-ci.
// ============================================================

const WAKE = /(?<!\p{L})(az+i[zs]e?|عزيز)(?!\p{L})/iu;
const WAKE_ALL = new RegExp(WAKE.source, 'giu');
// Seulement son nom, une ou plusieurs fois
const ONLY_WAKE = /^[^\p{L}]*((az+i[zs]e?|عزيز)[^\p{L}]*)+$/iu;

// « Aziz, tais-toi » : appliqué ici, sans attendre que Gemini obéisse
const HUSH = /^[^\p{L}]*(tais[- ]?toi|(ferme )?ta gueule|ferme ta bouche|ferme[- ]la|chut|silence|stop)(?!\p{L})/iu;

// « Ferme ta gueule, Aziz » : le nom peut aussi venir après, à la fin de la phrase
const HUSH_BEFORE =
  /(?<!\p{L})(tais[- ]?toi|(ferme )?ta gueule|ferme ta bouche|ferme[- ]la|chut|silence|stop)[^\p{L}]*(az+i[zs]e?|عزيز)[^\p{L}]*$/iu;

// Temps laissé à Gemini pour répondre une fois le nom entendu
const PASS_MS = 10_000;
// Après un « Aziz » tout seul (« Oui ? »), la phrase suivante n'a pas besoin du nom
const FOLLOW_UP_MS = 15_000;
// Attente de la transcription avant de jeter une réponse terminée
const LATE_TEXT_MS = 2_000;
// Un silence plus long sépare deux phrases
const NEW_SENTENCE_MS = 3_000;
// Le nom entendu juste après le début d'une réponse appartient encore à la question
const SAME_CALL_MS = 1_500;

/**
 * Repère un nouvel appel dans une transcription provisoire, renvoyée en entier à chaque mise à jour :
 * un « Aziz » déjà vu dans la phrase en cours ne compte pas une deuxième fois.
 */
class NameSpotter {
  constructor() {
    this.seen = 0;
  }

  /**
   * @param {string} text Phrase en cours, depuis son début
   * @param {boolean} final La phrase est terminée : la suivante repart de zéro
   * @returns {boolean} true si le nom vient d'être dit
   */
  spot(text, final) {
    const count = text.match(WAKE_ALL)?.length ?? 0;
    const isNew = count > this.seen;
    this.seen = final ? 0 : Math.max(this.seen, count);
    return isNew;
  }

  /** Nouvelle phrase, même si la fin de la précédente n'est jamais arrivée. */
  reset() {
    this.seen = 0;
  }
}

/** Ce qui suit le dernier « Aziz » d'une phrase, ou null si on ne l'appelle pas. */
function orderAfterName(sentence) {
  const call = [...sentence.matchAll(WAKE_ALL)].at(-1);
  return call ? sentence.slice(call.index + call[0].length) : null;
}

/** Lui dit-on de se taire dans cette phrase ? */
const isHush = (sentence) => HUSH.test(orderAfterName(sentence) ?? '') || HUSH_BEFORE.test(sentence);

// « Aziz, crie », « tu peux hurler ? », mais pas « arrête de crier », « crie pas » ni « pourquoi tu cries »
const SHOUT =
  /(?<!\p{L})(?<!(?:je|tu|il|elle|on|qui|ne|n'|pas|sans|arr[êe]te[rsz]?|stop) (?:de |d')?)(?:crie[rsz]?|hurle[rsz]?|gueuler)(?!\p{L})(?! (?:pas|plus(?! fort)|moins)(?!\p{L}))/iu;

/** Lui demande-t-on de crier dans cette phrase ? */
const isShout = (sentence) => SHOUT.test(sentence);

// « Aziz, ferme ta gueule et casse-toi » : il doit partir, pas seulement se taire
const HUSH_AND_LEAVE =
  /^(?:[^\p{L}]|et|puis)*(casse[- ]toi|barre[- ]toi|tire[- ]toi|d[ée]gage|pars|va[- ]t['’ ]?en|quitte)(?!\p{L})/iu;

/** Après lui avoir dit de se taire, lui ordonne-t-on aussi de partir ? */
function isHushAndLeave(sentence) {
  const order = orderAfterName(sentence) ?? '';
  const hush = order.match(HUSH);
  return Boolean(hush) && HUSH_AND_LEAVE.test(order.slice(hush[0].length));
}

class WakeGate {
  /**
   * @param {object} handlers
   * @param {(pcm: Buffer) => void} handlers.onAudio Voix autorisée
   * @param {() => void} handlers.onEnd Fin d'une réponse autorisée
   * @param {() => void} handlers.onCut Le bot doit se taire
   * @param {() => void} handlers.onBlocked Réponse jetée
   * @param {() => void} [handlers.onHush] « Tais-toi » repéré dans la transcription de Gemini
   * @param {() => void} [handlers.onStale] Réponse à du bavardage jetée, car on vient de l'appeler
   * @param {() => boolean} handlers.isSpeaking Le bot est en train de parler dans le salon
   * @param {() => boolean} [handlers.hasEars] Gemini n'a entendu que la personne qui l'a appelé, déjà reconnue par son oreille
   */
  constructor(handlers) {
    this.handlers = handlers;
    this.sentence = '';
    /** @type {string | null} Ce qui suit le nom dans la phrase en cours */
    this.order = null;
    this.lastHeardAt = 0;
    this.passUntil = 0;
    this.calledAlone = false;
    /** @type {{ allowed: boolean, muted: boolean, done: boolean, alone: boolean, held: Buffer[] } | null} */
    this.turn = null;
    this.answerStartedAt = 0;
    this.turnStartedAt = 0;
  }

  /** Une réponse est attendue ou en préparation. */
  get isBusy() {
    return Date.now() < this.passUntil || this.isAnswering;
  }

  /** Gemini est en train de préparer une réponse. */
  get isAnswering() {
    return Boolean(this.turn && !this.turn.done);
  }

  /** La réponse en cours de génération ne sera pas entendue. */
  get isMuted() {
    return Boolean(this.turn?.muted && !this.turn.done);
  }

  /** Une réponse autorisée est en cours. */
  get isReplying() {
    return Boolean(this.turn?.allowed && !this.turn.muted && !this.turn.done);
  }

  /** Autorise la prochaine réponse sans attendre le nom (salut d'arrivée, au revoir…). */
  grant(ms = PASS_MS) {
    this.passUntil = Date.now() + ms;
  }

  /** Morceau de transcription de ce qui est dit dans le salon. */
  heard(text) {
    const now = Date.now();
    if (now - this.lastHeardAt > NEW_SENTENCE_MS) {
      this.sentence = '';
      this.order = null;
    }
    this.lastHeardAt = now;
    // Une majuscule commence un nouveau mot, même si la transcription a oublié l'espace
    const separator = /^\p{Lu}/u.test(text) ? ' ' : '';
    this.sentence = (this.sentence + separator + text).slice(-300);

    // La phrase continue : Gemini ne répondra qu'à la fin
    if (now < this.passUntil) this.passUntil = Math.max(this.passUntil, now + PASS_MS);
    if (this.calledAlone && /\p{L}/u.test(text)) this.calledAlone = false;

    if (this.order !== null) this.order += separator + text;
    // Le dernier appel compte : « Aziz, c'est nul. Aziz, tais-toi »
    const call = [...this.sentence.matchAll(WAKE_ALL)].at(-1);
    if (call) this.order = this.sentence.slice(call.index + call[0].length);
    if ((this.order !== null && HUSH.test(this.order)) || HUSH_BEFORE.test(this.sentence)) {
      this.hush();
      this.handlers.onHush?.();
      return;
    }

    if (!call) return;
    this.calledAlone = ONLY_WAKE.test(this.sentence);
    this.sentence = '';

    if (this.turn && !this.turn.allowed && !this.turn.muted) return this.#release();
    if (this.handlers.isSpeaking()) {
      // Gemini n'entend rien pendant que le bot parle : c'est la question d'avant, transcrite en retard
      if (this.handlers.hasEars?.() || now - this.answerStartedAt < SAME_CALL_MS) return;
      // On l'appelle pendant qu'il parle : il s'arrête pour écouter
      if (this.turn) this.turn.muted = true;
      this.handlers.onCut();
    }
    this.grant();
  }

  /**
   * On vient de dire le nom du bot, entendu par l'oreille de la personne.
   * @returns {boolean} true si on l'appelle : il se tait, et la phrase doit être transmise à Gemini
   */
  calledWhileSpeaking() {
    if (!this.handlers.isSpeaking()) return false;
    if (this.turn) this.turn.muted = true;
    this.sentence = '';
    this.handlers.onCut();
    this.grant();
    return true;
  }

  /**
   * On vient de dire son nom alors qu'il ne parle pas, entendu par l'oreille de la personne :
   * Gemini transcrit parfois mal son nom, l'une des deux transcriptions suffit.
   * @param {number} lastVoiceAt Dernière fois que cette personne a parlé
   */
  called(lastVoiceAt) {
    if (this.turn && !this.turn.allowed && !this.turn.muted) {
      if (lastVoiceAt <= this.turnStartedAt) return this.#release();
      // Cette réponse retenue a commencé avant la fin de sa phrase : elle ne lui est pas destinée
      clearTimeout(this.timer);
      this.handlers.onStale?.();
      if (this.turn.done) this.turn = null;
      else this.turn.muted = true;
    }
    this.grant();
  }

  /** On lui a dit de se taire : rien ne passe jusqu'au prochain appel. */
  hush() {
    this.sentence = '';
    this.order = null;
    this.passUntil = 0;
    this.calledAlone = false;
    if (this.turn) this.turn.muted = true;
    if (this.handlers.isSpeaking()) this.handlers.onCut();
  }

  /** @param {Buffer} pcm Voix de Gemini */
  audio(pcm) {
    if (!this.turn || this.turn.done) this.#startTurn();
    if (this.turn.muted) return;
    if (this.turn.allowed) this.handlers.onAudio(pcm);
    else this.turn.held.push(pcm);
  }

  #startTurn() {
    this.#dropHeld();
    const now = Date.now();
    this.turnStartedAt = now;
    this.turn = { allowed: now < this.passUntil, muted: false, done: false, alone: false, held: [] };
    if (this.turn.allowed) this.#consumePass();
  }

  #consumePass() {
    this.passUntil = 0;
    this.answerStartedAt = Date.now();
    this.turn.alone = this.calledAlone;
    this.calledAlone = false;
  }

  #release() {
    const { turn } = this;
    clearTimeout(this.timer);
    turn.allowed = true;
    this.#consumePass();
    for (const pcm of turn.held.splice(0)) this.handlers.onAudio(pcm);
    if (turn.done) this.#finish();
  }

  #finish() {
    if (!this.turn.muted) this.handlers.onEnd();
    if (this.turn.alone) this.grant(FOLLOW_UP_MS);
    this.turn = null;
  }

  /** Gemini a fini sa réponse, ou l'a arrêtée parce que quelqu'un parle. */
  end() {
    if (!this.turn || this.turn.done) return;
    this.turn.done = true;
    if (this.turn.allowed) return this.#finish();
    this.timer = setTimeout(() => this.#dropHeld(), LATE_TEXT_MS);
    this.timer.unref();
  }

  /** La réponse en cours se poursuit après une action : elle garde son autorisation. */
  keepPass() {
    if (this.turn?.allowed && !this.turn.muted) this.grant();
  }

  #dropHeld() {
    clearTimeout(this.timer);
    const blocked = this.turn && !this.turn.allowed && !this.turn.muted;
    this.turn = null;
    if (blocked) this.handlers.onBlocked();
  }

  close() {
    clearTimeout(this.timer);
    this.turn = null;
  }
}

module.exports = {
  WakeGate,
  NameSpotter,
  orderAfterName,
  isHush,
  isHushAndLeave,
  isShout,
  HUSH,
  WAKE,
  ONLY_WAKE,
  NEW_SENTENCE_MS,
};
