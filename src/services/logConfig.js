// ============================================================
// logConfig.js — Configuration du salon de logs (réglage « log » de la base)
// Structure : { logChannelId: string | null, lastAnnouncedVersion?: string }
// ============================================================

const { getDatabase } = require('./database');

const KEY = 'log';

function loadLogConfig() {
  return { logChannelId: null, ...getDatabase().getSetting(KEY) };
}

function saveLogConfig(config) {
  getDatabase().setSetting(KEY, config);
}

/** Modifie puis sauvegarde la configuration. */
function updateLogConfig(mutate) {
  return getDatabase().transaction(() => {
    const config = loadLogConfig();
    mutate(config);
    saveLogConfig(config);
    return config;
  });
}

module.exports = { loadLogConfig, saveLogConfig, updateLogConfig };
