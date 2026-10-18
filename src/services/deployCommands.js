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
      // Serveurs uniquement (pas de DM), installable sur n'importe quel serveur
      json.contexts = [0];
      json.integration_types = [0];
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
  if (!DISCORD_TOKEN || !CLIENT_ID) {
    throw new Error('Variables manquantes : DISCORD_TOKEN et CLIENT_ID sont requis.');
  }

  const { guildCommands, globalCommands } = buildPayloads(commands);
  const rest = new REST({ version: '10' }).setToken(DISCORD_TOKEN);

  log.info('Enregistrement des commandes slash...');

  // Toutes les commandes sont globales : disponibles sur tous les serveurs où le bot est invité
  // (la propagation d'une nouvelle commande par Discord peut prendre jusqu'à ~1 h).
  await rest.put(Routes.applicationCommands(CLIENT_ID), { body: [...guildCommands, ...globalCommands] });
  log.info(
    `${guildCommands.length + globalCommands.length} commandes globales enregistrées (dont en DM : ${globalCommands.map((c) => '/' + c.name).join(', ')})`,
  );

  // Retire les anciennes commandes propres au serveur principal, sinon elles apparaissent en double.
  // Fait seulement s'il en reste (donc une fois), et après l'enregistrement global réussi ;
  // un échec ici n'invalide pas le déploiement.
  if (GUILD_ID) {
    try {
      const route = Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID);
      const stale = await rest.get(route);
      if (stale.length) {
        await rest.put(route, { body: [] });
        log.info(
          `${stale.length} ancienne(s) commande(s) du serveur principal supprimée(s) (remplacées par les globales)`,
        );
      }
    } catch (err) {
      log.warn(`Nettoyage des anciennes commandes du serveur principal impossible : ${err.message}`);
    }
  }
}

module.exports = { deployCommands, buildPayloads };
