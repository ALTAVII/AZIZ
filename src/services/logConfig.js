// ============================================================
// logConfig.js — Configuration du salon de logs (logConfig.json)
// Structure : { logChannelId: string | null, lastAnnouncedVersion?: string }
// ============================================================

const { LOG_CONFIG_FILE } = require('../config');
const { createJsonStore } = require('../utils/jsonStore');

const store = createJsonStore(LOG_CONFIG_FILE, () => ({ logChannelId: null }));

module.exports = {
  loadLogConfig: store.load,
  saveLogConfig: store.save,
  updateLogConfig: store.update,
};
