// ============================================================
// leaveRequest.js — Départ demandé à la voix, avec confirmation
//
// Gemini comprend la demande et le « oui » ; ce module vérifie que la question a
// vraiment été posée et que quelqu'un a parlé ensuite, avant d'autoriser le départ.
// ============================================================

const CONFIRM_WITHIN_MS = 60_000;

/** Action mise à disposition de Gemini */
const LEAVE_TOOL = {
  name: 'quitter_le_salon',
  description:
    'Fait quitter le salon vocal au bot, en deux étapes. ' +
    "Étape « demander » : dès que quelqu'un demande au bot de partir ou de quitter le salon. " +
    "Étape « confirmer » : seulement après que quelqu'un a répondu oui à la question « tu es sûr ? ».",
  behavior: 'BLOCKING',
  parameters: {
    type: 'OBJECT',
    properties: { etape: { type: 'STRING', enum: ['demander', 'confirmer'] } },
    required: ['etape'],
  },
};

const ASK =
  "Demande en une phrase courte si on est sûr de vouloir que tu partes, puis attends la réponse. N'en dis pas plus.";

class LeaveRequest {
  constructor() {
    this.pending = null;
  }

  /** Le bot parle : si une demande est en cours, c'est qu'il pose la question. */
  botSpoke() {
    if (this.pending) this.pending.asked = true;
  }

  /** Quelqu'un parle dans le salon : ça ne compte comme réponse qu'après la question. */
  memberSpoke() {
    if (this.pending?.asked) this.pending.answered = true;
  }

  /**
   * @param {string} step 'demander' | 'confirmer'
   * @returns {{ leave: boolean, instruction: string }} `instruction` est renvoyée à Gemini
   */
  handle(step, now = Date.now()) {
    const { pending } = this;
    if (step === 'confirmer' && pending?.answered && now - pending.since <= CONFIRM_WITHIN_MS) {
      this.pending = null;
      return { leave: true, instruction: 'Départ confirmé. Dis au revoir en une phrase très courte.' };
    }
    this.pending = { since: now, asked: false, answered: false };
    return { leave: false, instruction: ASK };
  }
}

module.exports = { LeaveRequest, LEAVE_TOOL };
