const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');

// Présentation de chaque catégorie (nom du dossier dans src/commands)
const CATEGORIES = {
  moderation: { icon: '🛡️', label: 'Modération' },
  fun: { icon: '🎮', label: 'Fun & Musique' },
  media: { icon: '🖼️', label: 'Médias' },
  roles: { icon: '🎭', label: 'Rôles-réactions' },
  utility: { icon: '🧰', label: 'Utilitaires' },
};
const DEFAULT_CATEGORY = { icon: '📦', label: 'Autres' };
const FIELD_LIMIT = 1024;

// /help — Affiche toutes les fonctionnalités et commandes du bot
module.exports = {
  data: new SlashCommandBuilder()
    .setName('help')
    .setDescription('Affiche toutes les fonctionnalités et commandes du bot'),

  async execute(interaction) {
    const { client } = interaction;

    // Regroupe les commandes par catégorie, dans l'ordre de CATEGORIES
    const groups = new Map();
    for (const command of client.commands.values()) {
      const key = command.category in CATEGORIES ? command.category : 'other';
      if (!groups.has(key)) groups.set(key, []);
      const lock = command.access ? ' 🔒' : '';
      groups.get(key).push(`> **/${command.data.name}**${lock}\n> ${command.data.description}`);
    }

    const order = [...Object.keys(CATEGORIES), 'other'];
    const fields = order
      .filter((key) => groups.has(key))
      .map((key) => {
        const { icon, label } = CATEGORIES[key] ?? DEFAULT_CATEGORY;
        const value = groups.get(key).join('\n');
        return {
          name: `${icon} ${label} — ${groups.get(key).length}`,
          value: value.length > FIELD_LIMIT ? `${value.slice(0, FIELD_LIMIT - 1)}…` : value,
        };
      });

    const embed = new EmbedBuilder()
      .setAuthor({ name: client.user.username, iconURL: client.user.displayAvatarURL() })
      .setTitle("✨ Tout ce qu'Aziz sait faire")
      .setDescription(
        `Voici mes **${client.commands.size} commandes**, classées par catégorie.\n🔒 = réservée aux admins / modérateurs.`,
      )
      .setColor(0x5865f2)
      .setThumbnail(client.user.displayAvatarURL({ size: 256 }))
      .addFields(fields)
      .setFooter({ text: `Demandé par ${interaction.user.username}`, iconURL: interaction.user.displayAvatarURL() })
      .setTimestamp();

    await interaction.reply({ embeds: [embed] });
  },
};
