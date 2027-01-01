// ============================================================
// logConfig.js — Configuration du salon de logs (réglage « log » de la base)
// Structure : { logChannelId: string | null, lastAnnouncedVersion?: string }
// ============================================================

const { getDatabase } = require('./database');

const KEY = 'log';

async function loadLogConfig() {
  const database = await getDatabase();
  return { logChannelId: null, ...(await database.getSetting(KEY)) };
}

async function saveLogConfig(config) {
  const database = await getDatabase();
  await database.setSetting(KEY, config);
}

/** Modifie puis sauvegarde la configuration. */
async function updateLogConfig(mutate) {
  const config = await loadLogConfig();
  mutate(config);
  await saveLogConfig(config);
  return config;
}

module.exports = { loadLogConfig, saveLogConfig, updateLogConfig };
