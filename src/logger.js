// ============================================================
// logger.js — Logger minimal (horodatage + niveau + portée), sans dépendance
// Niveau réglable via LOG_LEVEL (debug | info | warn | error), défaut : info
// ============================================================

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const threshold = LEVELS[(process.env.LOG_LEVEL || 'info').toLowerCase()] ?? LEVELS.info;

function formatArg(arg) {
  return arg instanceof Error ? (arg.stack ?? arg.message) : arg;
}

function write(level, scope, args) {
  if (LEVELS[level] < threshold) return;
  const method = level === 'debug' ? 'log' : level;
  console[method](`${new Date().toISOString()} ${level.toUpperCase().padEnd(5)} [${scope}]`, ...args.map(formatArg));
}

/**
 * @param {string} scope Nom du module (ex: "ban", "server")
 */
function createLogger(scope) {
  return {
    debug: (...args) => write('debug', scope, args),
    info: (...args) => write('info', scope, args),
    warn: (...args) => write('warn', scope, args),
    error: (...args) => write('error', scope, args),
  };
}

module.exports = { createLogger };
