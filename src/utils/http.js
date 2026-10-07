// ============================================================
// http.js — fetch avec timeout (évite qu'une requête sans réponse bloque indéfiniment)
// ============================================================

const DEFAULT_TIMEOUT_MS = 15_000;

/**
 * @param {string | URL} url
 * @param {RequestInit} [options]
 * @param {number} [timeoutMs]
 * @returns {Promise<Response>}
 */
function fetchWithTimeout(url, options = {}, timeoutMs = DEFAULT_TIMEOUT_MS) {
  return fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
}

/**
 * Télécharge un fichier (CDN Discord, etc.) et retourne un Buffer.
 * @param {string} url
 * @returns {Promise<Buffer>}
 */
async function downloadBuffer(url) {
  const response = await fetchWithTimeout(url, {}, 30_000);
  if (!response.ok) {
    throw new Error(`Téléchargement de l'image échoué (HTTP ${response.status})`);
  }
  return Buffer.from(await response.arrayBuffer());
}

module.exports = { fetchWithTimeout, downloadBuffer };
