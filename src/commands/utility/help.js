const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');

// Présentation de chaque catégorie (nom du dossier dans src/commands), dans l'ordre des pages
const CATEGORIES = {
  moderation: { icon: '🛡️', label: 'Modération' },
  fun: { icon: '🎮', label: 'Fun & Musique' },
  media: { icon: '🖼️', label: 'Médias' },
  roles: { icon: '🎭', label: 'Rôles-réactions' },
  utility: { icon: '🧰', label: 'Utilitaires' },
};
const DEFAULT_CATEGORY = { icon: '📦', label: 'Autres' };
const DESCRIPTION_LIMIT = 4096;

/** Regroupe les commandes par catégorie, sans les catégories vides. @returns {{ key: string, icon: string, label: string, commands: object[] }[]} */
function buildCategories(commands) {
  const groups = new Map();
  for (const command of commands.values()) {
    const key = command.category in CATEGORIES ? command.category : 'other';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(command);
  }

  return [...Object.keys(CATEGORIES), 'other']
    .filter((key) => groups.has(key))
    .map((key) => ({ key, ...(CATEGORIES[key] ?? DEFAULT_CATEGORY), commands: groups.get(key) }));
}

/**
 * Construit une page : 0 = accueil, 1..n = une catégorie par page.
 * @returns {import('discord.js').BaseMessageOptions}
 */
function buildPage(client, user, page) {
  const categories = buildCategories(client.commands);
  const lastPage = categories.length;
  const current = Math.min(Math.max(page, 0), lastPage);

  const embed = new EmbedBuilder()
    .setAuthor({ name: client.user.username, iconURL: client.user.displayAvatarURL() })
    .setColor(0x5865f2)
    .setThumbnail(client.user.displayAvatarURL({ size: 256 }))
    .setFooter({
      text: `Page ${current + 1}/${lastPage + 1} • Demandé par ${user.username}`,
      iconURL: user.displayAvatarURL(),
    });

  if (current === 0) {
    const summary = categories.map((c) => `${c.icon} **${c.label}** — ${c.commands.length} commande(s)`).join('\n');
    embed
      .setTitle("✨ Tout ce qu'Aziz sait faire")
      .setDescription(
        `Voici mes **${client.commands.size} commandes**, classées par catégorie.\n` +
          `Utilise les boutons ci-dessous pour naviguer.\n🔒 = réservée aux admins / modérateurs.\n\n${summary}`,
      );
  } else {
    const { icon, label, commands } = categories[current - 1];
    const lines = commands
      .map((c) => `**/${c.data.name}**${c.access ? ' 🔒' : ''}\n> ${c.data.description}`)
      .join('\n\n');
    embed
      .setTitle(`${icon} ${label}`)
      .setDescription(lines.length > DESCRIPTION_LIMIT ? `${lines.slice(0, DESCRIPTION_LIMIT - 1)}…` : lines);
  }

  // Suffixe par bouton : deux boutons peuvent viser la même page (ex. Accueil et Précédent sur la page 2), or les customId doivent être uniques
  const customId = (target, role) => `help-${Math.max(target, 0)}-${user.id}-${role}`;
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(customId(0, 'home'))
      .setEmoji('🏠')
      .setLabel('Accueil')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(current === 0),
    new ButtonBuilder()
      .setCustomId(customId(current - 1, 'prev'))
      .setEmoji('◀️')
      .setLabel('Précédent')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(current === 0),
    new ButtonBuilder()
      .setCustomId(customId(current + 1, 'next'))
      .setEmoji('▶️')
      .setLabel('Suivant')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(current === lastPage),
  );

  return { embeds: [embed], components: [row] };
}

/** Bouton de navigation : customId "help-<page>-<userId>-<bouton>" (le contrôle de l'utilisateur est fait en amont). */
async function handleHelpButton(interaction, type) {
  const page = Number.parseInt(type, 10) || 0;
  await interaction.update(buildPage(interaction.client, interaction.user, page));
}

// /help — Affiche toutes les fonctionnalités et commandes du bot, page par catégorie
module.exports = {
  data: new SlashCommandBuilder()
    .setName('help')
    .setDescription('Affiche toutes les fonctionnalités et commandes du bot'),

  buttons: { help: handleHelpButton },

  async execute(interaction) {
    await interaction.reply(buildPage(interaction.client, interaction.user, 0));
  },
};
