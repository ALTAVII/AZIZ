// ============================================================
// deployCommands.js — Enregistrement des commandes slash auprès de Discord
// Les définitions viennent directement des modules de src/commands.
// ============================================================

const { REST, Routes } = require('discord.js');
const { DISCORD_TOKEN, CLIENT_ID, GUILD_ID } = require('../config');
const { loadCommands } = require('../commands');
const { createLogger } = require('../logger');

const log = createLogger('deploy');

/**
 * Sépare les commandes de serveur des commandes globales (accessibles en DM)
 * et les convertit en JSON pour l'API Discord.
 * @param {import('discord.js').Collection<string, object>} commands
 */
function buildPayloads(commands) {
  const guildCommands = [];
  const globalCommands = [];

  for (const command of commands.values()) {
    const json = command.data.toJSON();
    if (command.global) {
      // Forcer les contextes (0: Guild, 1: Bot DM, 2: Private Channel)
      json.contexts = [0, 1, 2];
      // Forcer l'installation (0: Serveur, 1: Utilisateur)
      json.integration_types = [0, 1];
      globalCommands.push(json);
    } else {
      guildCommands.push(json);
    }
  }

  return { guildCommands, globalCommands };
}

/**
 * Enregistre toutes les commandes. Lève une erreur en cas d'échec.
 * @param {import('discord.js').Collection<string, object>} [commands]
 */
async function deployCommands(commands = loadCommands()) {
  if (!DISCORD_TOKEN || !CLIENT_ID || !GUILD_ID) {
    throw new Error('Variables manquantes : DISCORD_TOKEN, CLIENT_ID et GUILD_ID sont requis.');
  }

  const { guildCommands, globalCommands } = buildPayloads(commands);
  const rest = new REST({ version: '10' }).setToken(DISCORD_TOKEN);

  log.info('Enregistrement des commandes slash...');

  // Au niveau du serveur (Guild) — instantané
  await rest.put(Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID), { body: guildCommands });
  log.info(`${guildCommands.length} commandes de serveur enregistrées`);

  // Global (pour les DMs)
  await rest.put(Routes.applicationCommands(CLIENT_ID), { body: globalCommands });
  log.info(
    `${globalCommands.length} commandes globales enregistrées (${globalCommands.map((c) => '/' + c.name).join(', ')})`,
  );
}

module.exports = { deployCommands, buildPayloads };
