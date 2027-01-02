// ============================================================
// commands/index.js — Chargement automatique des commandes
//
// Chaque fichier de src/commands/<catégorie>/<nom>.js exporte :
//   data     SlashCommandBuilder (obligatoire)
//   execute  fonction (interaction) (obligatoire)
//   access   'admin' | 'home-admin' | { mod: PermissionFlagsBits.X } (optionnel, voir utils/permissions.js)
//   global   true pour une commande globale, accessible aussi en DM (optionnel)
//   buttons  { <action>: (interaction, type) => … } gestionnaires de boutons (optionnel)
//   forms    { <action>: (interaction, type) => … } menus et fenêtres de saisie (optionnel)
//   autocomplete  fonction (interaction) pour les options avec suggestions (optionnel)
//
// Pour ajouter une commande, il suffit de créer son fichier : elle est
// chargée, déployée sur Discord et routée automatiquement.
// ============================================================

const fs = require('fs');
const path = require('path');
const { Collection } = require('discord.js');

/** Liste récursivement les fichiers .js (hors index.js et fichiers préfixés par "_"). */
function listCommandFiles(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...listCommandFiles(fullPath));
    } else if (entry.name.endsWith('.js') && entry.name !== 'index.js' && !entry.name.startsWith('_')) {
      files.push(fullPath);
    }
  }
  return files;
}

/**
 * Charge et valide toutes les commandes. Une commande mal formée ou en double
 * fait échouer le démarrage immédiatement, plutôt qu'à l'exécution.
 * @returns {Collection<string, object>} nom de commande → module
 */
function loadCommands() {
  const commands = new Collection();

  for (const file of listCommandFiles(__dirname)) {
    const command = require(file);
    const relative = path.relative(__dirname, file);

    if (!command.data?.name || typeof command.execute !== 'function') {
      throw new Error(`Commande invalide (${relative}) : "data" et "execute" sont requis`);
    }
    if (commands.has(command.data.name)) {
      throw new Error(`Commande en double : /${command.data.name} (${relative})`);
    }
    command.category = relative.split(path.sep)[0];
    commands.set(command.data.name, command);
  }

  return commands;
}

/**
 * Regroupe les gestionnaires de boutons (ou de menus et fenêtres) déclarés par les commandes.
 * @param {Collection<string, object>} commands
 * @param {'buttons' | 'forms'} [kind]
 * @returns {Map<string, Function>} action (1er segment du customId) → gestionnaire
 */
function collectHandlers(commands, kind = 'buttons') {
  const handlers = new Map();

  for (const command of commands.values()) {
    for (const [action, handler] of Object.entries(command[kind] ?? {})) {
      if (handlers.has(action)) {
        throw new Error(`Gestionnaire en double : "${action}" (/${command.data.name})`);
      }
      handlers.set(action, handler);
    }
  }

  return handlers;
}

module.exports = { loadCommands, collectHandlers };
