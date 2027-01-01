const { Events } = require('discord.js');
const music = require('../services/music');
const { createLogger } = require('../logger');

const log = createLogger('musique');

/** Musique en vocal : suit les arrivées et départs du salon (voir services/music). */
async function onVoiceState(oldState, newState) {
  try {
    await music.handleVoiceState(oldState, newState);
  } catch (err) {
    log.error('Erreur du suivi vocal :', err);
  }
}

module.exports = [{ name: Events.VoiceStateUpdate, execute: onVoiceState }];
