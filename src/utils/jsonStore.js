// ============================================================
// jsonStore.js — Lecture / écriture de fichiers JSON fiable
//  - écriture atomique : fichier temporaire + rename, donc jamais de
//    fichier tronqué si le bot plante pendant l'écriture ;
//  - fichier illisible : copie de sauvegarde conservée (au lieu d'être
//    silencieusement écrasée à la prochaine sauvegarde).
// ============================================================

const fs = require('fs');
const path = require('path');
const { createLogger } = require('../logger');

const log = createLogger('jsonStore');

/**
 * Écrit `data` en JSON de façon atomique.
 * @param {string} file
 * @param {unknown} data
 */
function writeJsonAtomic(file, data) {
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    const fd = fs.openSync(tmp, 'w');
    try {
      fs.writeSync(fd, JSON.stringify(data, null, 2));
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }

    try {
      fs.renameSync(tmp, file);
    } catch (err) {
      // Sous Windows, rename peut échouer (EPERM/EBUSY) si un autre processus
      // (antivirus, éditeur…) tient le fichier cible : on copie par-dessus.
      log.warn(`rename ${path.basename(file)} impossible (${err.code}), copie directe`);
      fs.copyFileSync(tmp, file);
    }
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

/**
 * Lit un fichier JSON. Retourne les valeurs par défaut si le fichier est
 * absent ou illisible (dans ce dernier cas il est mis de côté pour ne pas être perdu).
 * @template T
 * @param {string} file
 * @param {() => T} defaults
 * @returns {T}
 */
function readJson(file, defaults) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf-8');
  } catch (err) {
    if (err.code !== 'ENOENT') log.error(`Lecture de ${path.basename(file)} impossible :`, err);
    return defaults();
  }

  try {
    const content = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw; // ignore un éventuel BOM UTF-8
    const parsed = JSON.parse(content);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('le contenu doit être un objet JSON');
    }
    return { ...defaults(), ...parsed };
  } catch (err) {
    const backup = `${file}.corrupt-${Date.now()}`;
    try {
      fs.renameSync(file, backup);
      log.error(`${path.basename(file)} illisible (${err.message}) — copie conservée : ${path.basename(backup)}`);
    } catch (renameErr) {
      log.error(`${path.basename(file)} illisible (${err.message}) et sauvegarde impossible :`, renameErr);
    }
    return defaults();
  }
}

/**
 * Crée un petit store lié à un fichier JSON.
 * @template T
 * @param {string} file
 * @param {() => T} defaults
 */
function createJsonStore(file, defaults) {
  return {
    /** @returns {T} */
    load: () => readJson(file, defaults),

    /** @param {T} data */
    save: (data) => writeJsonAtomic(file, data),

    /**
     * Charge, modifie puis sauvegarde en une seule étape synchrone : évite
     * d'écraser une modification faite entre-temps par une autre commande.
     * @param {(data: T) => void} mutate
     * @returns {T}
     */
    update(mutate) {
      const data = readJson(file, defaults);
      mutate(data);
      writeJsonAtomic(file, data);
      return data;
    },
  };
}

module.exports = { createJsonStore, readJson, writeJsonAtomic };
