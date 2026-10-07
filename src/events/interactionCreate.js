const { Events, MessageFlags } = require('discord.js');
const { canUse, denyMessage } = require('../utils/permissions');
const { collectButtonHandlers } = require('../commands');
const { createLogger } = require('../logger');

const log = createLogger('interaction');

/** Informe l'utilisateur qu'une erreur est survenue (sans jamais lever d'erreur à son tour). */
async function replyWithError(interaction) {
  const payload = { content: '❌ Une erreur est survenue, réessaie dans un instant.', flags: MessageFlags.Ephemeral };
  try {
    if (interaction.deferred || interaction.replied) {
      await interaction.followUp(payload);
    } else {
      await interaction.reply(payload);
    }
  } catch (err) {
    log.debug(`Réponse d'erreur impossible : ${err.message}`);
  }
}

/**
 * Boutons : customId = "<action>-<type>-<userId>". Seule la personne qui a lancé
 * la commande peut cliquer ; l'action est routée vers le gestionnaire déclaré par la commande.
 */
async function handleButton(interaction, buttonHandlers) {
  const [action, type, userId] = interaction.customId.split('-');

  if (interaction.user.id !== userId) {
    return interaction.reply({
      content: '❌ Seule la personne ayant lancé la commande peut interagir.',
      flags: MessageFlags.Ephemeral,
    });
  }

  // Les actions inconnues (ex: "stillplaying", géré par un collecteur) sont ignorées ici
  await buttonHandlers.get(action)?.(interaction, type);
}

async function handleCommand(interaction) {
  const command = interaction.client.commands.get(interaction.commandName);
  if (!command) return;

  if (!canUse(interaction, command.access)) {
    return interaction.reply({ content: denyMessage(command.access), flags: MessageFlags.Ephemeral });
  }

  await command.execute(interaction);
}

/**
 * @param {import('discord.js').Client} client
 */
function createInteractionHandler(client) {
  const buttonHandlers = collectButtonHandlers(client.commands);

  return async function onInteractionCreate(interaction) {
    try {
      if (interaction.isButton()) {
        await handleButton(interaction, buttonHandlers);
      } else if (interaction.isChatInputCommand()) {
        await handleCommand(interaction);
      }
    } catch (err) {
      log.error(`Erreur non gérée (${interaction.commandName ?? interaction.customId}) :`, err);
      await replyWithError(interaction);
    }
  };
}

module.exports = { name: Events.InteractionCreate, createHandler: createInteractionHandler };
