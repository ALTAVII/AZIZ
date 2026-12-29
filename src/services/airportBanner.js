// ============================================================
// airportBanner.js — Génération de la bannière PNG (/aéroport)
// Utilise @napi-rs/canvas : avatar circulaire avec liseré coloré,
// titre (« Bienvenue » / « À bientôt »), « sur le serveur Discord » et nom du serveur.
// ============================================================

const fs = require('fs');
const path = require('path');
const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');
const { ASSETS_DIR } = require('../config');
const { downloadBuffer } = require('../utils/http');
const { createLogger } = require('../logger');

const log = createLogger('airport-banner');

const BANNER_WIDTH = 820;
const BANNER_HEIGHT = 260;
const CUSTOM_FONT_FAMILY = 'AirportBannerCustom';
const FALLBACK_FONT_FAMILY = 'Segoe UI, Arial, Liberation Sans, DejaVu Sans, sans-serif';

let resolvedFontFamily = null;

/**
 * Recherche et enregistre une police personnalisée depuis `assets/` :
 *   1. `assets/banner-font.ttf` ou `assets/banner-font.otf`
 *   2. Premier fichier `.ttf` ou `.otf` trouvé dans `assets/`
 *   3. Sinon, retombe sur une police système.
 * @returns {string}
 */
function resolveBannerFont() {
  if (resolvedFontFamily) return resolvedFontFamily;

  try {
    if (fs.existsSync(ASSETS_DIR)) {
      const preferred = ['banner-font.ttf', 'banner-font.otf'].map((name) => path.join(ASSETS_DIR, name));
      let fontPath = preferred.find((p) => fs.existsSync(p));

      if (!fontPath) {
        const candidates = fs
          .readdirSync(ASSETS_DIR)
          .filter((name) => /\.(ttf|otf)$/i.test(name))
          .sort();
        if (candidates.length > 0) {
          fontPath = path.join(ASSETS_DIR, candidates[0]);
        }
      }

      if (fontPath && GlobalFonts.registerFromPath(fontPath, CUSTOM_FONT_FAMILY)) {
        log.info(`Police personnalisée chargée : ${path.basename(fontPath)}`);
        resolvedFontFamily = `"${CUSTOM_FONT_FAMILY}", ${FALLBACK_FONT_FAMILY}`;
        return resolvedFontFamily;
      }
    }
  } catch (err) {
    log.warn(`Chargement de la police personnalisée impossible (${err.message}), utilisation de la police système.`);
  }

  resolvedFontFamily = FALLBACK_FONT_FAMILY;
  return resolvedFontFamily;
}

/**
 * Rend un nom dessinable avec une police classique : les lettres Unicode stylisées
 * (« 𝑪𝒂𝒏𝚤𝒎 ») redeviennent des lettres normales (« Canım ») et les emojis sont retirés,
 * sinon ils s'affichent en carrés sur les machines sans police adaptée.
 * @param {string | null | undefined} text
 * @returns {string}
 */
function toDrawableText(text) {
  return (text || '')
    .normalize('NFKC')
    .replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}]\u200D?|\uFE0F/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Ajuste la taille de police pour que `text` tienne dans `maxWidth` (tronque en dernier recours). */
function fitText(ctx, text, { weight = 'bold', startSize = 40, minSize = 20, maxWidth, fontFamily }) {
  let size = startSize;
  while (size >= minSize) {
    ctx.font = `${weight} ${size}px ${fontFamily}`;
    if (ctx.measureText(text).width <= maxWidth) {
      return { font: ctx.font, text };
    }
    size -= 2;
  }

  ctx.font = `${weight} ${minSize}px ${fontFamily}`;
  let truncated = text;
  while (truncated.length > 1 && ctx.measureText(`${truncated}…`).width > maxWidth) {
    truncated = truncated.slice(0, -1);
  }
  return { font: ctx.font, text: truncated === text ? text : `${truncated}…` };
}

/**
 * Charge l'image d'avatar depuis un Buffer ou une URL. Retourne `null` en cas d'échec.
 * @param {string | Buffer | null | undefined} avatarSource
 */
async function loadAvatarImage(avatarSource) {
  if (!avatarSource) return null;
  try {
    const buffer = Buffer.isBuffer(avatarSource) ? avatarSource : await downloadBuffer(avatarSource);
    return await loadImage(buffer);
  } catch (err) {
    log.warn(`Téléchargement de l'avatar impossible (${err.message}), utilisation d'un avatar par défaut.`);
    return null;
  }
}

/**
 * Génère la bannière PNG d'arrivée ou de départ.
 * @param {string} title « Bienvenue » ou « À bientôt »
 * @param {string | Buffer | null | undefined} avatarUrl URL de l'avatar Discord (ou Buffer)
 * @param {string} serverName Nom du serveur Discord
 * @param {{ ringColor?: string }} [options]
 * @returns {Promise<Buffer>}
 */
async function generateAirportBanner(title, avatarUrl, serverName, { ringColor = '#D9714E' } = {}) {
  const fontFamily = resolveBannerFont();
  const canvas = createCanvas(BANNER_WIDTH, BANNER_HEIGHT);
  const ctx = canvas.getContext('2d');

  // Avatar circulaire à gauche avec liseré coloré
  const cx = 144;
  const cy = BANNER_HEIGHT / 2;
  const radius = 84;

  const avatarImg = await loadAvatarImage(avatarUrl);

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();

  if (avatarImg) {
    ctx.drawImage(avatarImg, cx - radius, cy - radius, radius * 2, radius * 2);
  } else {
    ctx.fillStyle = '#36393F';
    ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
  }
  ctx.restore();

  // Anneau coloré autour de l'avatar
  ctx.beginPath();
  ctx.arc(cx, cy, radius + 4, 0, Math.PI * 2);
  ctx.lineWidth = 8;
  ctx.strokeStyle = ringColor;
  ctx.stroke();

  // Bloc texte à droite de l'avatar
  const textX = 272;
  const maxTextWidth = BANNER_WIDTH - textX - 36;
  ctx.fillStyle = '#FFFFFF';
  ctx.textBaseline = 'alphabetic';

  const titleFit = fitText(ctx, title || 'Bienvenue', {
    weight: 'bold',
    startSize: 66,
    minSize: 36,
    maxWidth: maxTextWidth,
    fontFamily,
  });
  ctx.font = titleFit.font;
  ctx.fillText(titleFit.text, textX, 108);

  ctx.font = `28px ${fontFamily}`;
  ctx.fillText('sur le serveur Discord', textX, 152);

  const serverFit = fitText(ctx, toDrawableText(serverName) || 'Serveur Discord', {
    weight: 'bold',
    startSize: 40,
    minSize: 20,
    maxWidth: maxTextWidth,
    fontFamily,
  });
  ctx.font = serverFit.font;
  ctx.fillText(serverFit.text, textX, 200);

  return canvas.toBuffer('image/png');
}

module.exports = {
  BANNER_WIDTH,
  BANNER_HEIGHT,
  generateAirportBanner,
  resolveBannerFont,
  toDrawableText,
};
