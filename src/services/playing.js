// ============================================================
// playing.js — Qui est actuellement "en jeu" (/jouer, /stop)
// Un seul joueur à la fois : l'état est partagé entre les commandes et les boutons.
// ============================================================

/** @type {{ userId: string, username: string, gameName: string, timeoutId: NodeJS.Timeout | null } | null} */
let current = null;

module.exports = {
  get: () => current,

  set(state) {
    current = state;
  },

  /** Réinitialise l'état et annule le rappel d'1 heure en attente. */
  clear() {
    if (current?.timeoutId) clearTimeout(current.timeoutId);
    current = null;
  },
};
