const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');

const DEFAULT_COLOR = 0x5865f2; // Blurple

const NAMED_COLORS = {
  rouge: 0xff0000,
  vert: 0x00ff00,
  bleu: 0x0000ff,
  jaune: 0xffff00,
  orange: 0xffa500,
  violet: 0x800080,
  noir: 0x000000,
  blanc: 0xffffff,
};

/**
 * Convertit l'option "couleur" (hex "#RRGGBB" ou nom français) en entier.
 * Une valeur invalide retombe sur la couleur par défaut (au lieu de faire échouer la commande).
 * @param {string | null} option
 * @returns {number}
 */
function parseColor(option) {
  if (!option) return DEFAULT_COLOR;
  if (option.startsWith('#')) {
    return /^#[0-9a-f]{6}$/i.test(option) ? parseInt(option.slice(1), 16) : DEFAULT_COLOR;
  }
  return NAMED_COLORS[option.toLowerCase()] ?? DEFAULT_COLOR;
}

// /embed — Crée et envoie un message embed
module.exports = {
  access: 'admin',
  parseColor,
  data: new SlashCommandBuilder()
    .setName('embed')
    .setDescription('Crée et envoie un message embed personnalisé')
    .addStringOption((option) => option.setName('titre').setDescription("Le titre de l'embed").setRequired(true))
    .addStringOption((option) =>
      option
        .setName('description')
        .setDescription("La description de l'embed (tu peux utiliser \\n pour un retour à la ligne)")
        .setRequired(true),
    )
    .addStringOption((option) =>
      option
        .setName('couleur')
        .setDescription('Couleur hexadécimale (ex: #FF0000) ou nom (défaut: bleu)')
        .setRequired(false),
    )
    .addChannelOption((option) =>
      option.setName('salon').setDescription("Le salon où envoyer l'embed (défaut: salon actuel)").setRequired(false),
    ),

  async execute(interaction) {
    const titre = interaction.options.getString('titre');
    const description = interaction.options.getString('description').replace(/\\n/g, '\n');
    const couleur = parseColor(interaction.options.getString('couleur'));
    const salon = interaction.options.getChannel('salon') || interaction.channel;

    const embed = new EmbedBuilder().setTitle(titre).setDescription(description).setColor(couleur);

    try {
      await salon.send({ embeds: [embed] });
      await interaction.reply({
        content: `✅ Embed envoyé avec succès dans <#${salon.id}> !`,
        flags: MessageFlags.Ephemeral,
      });
    } catch (err) {
      await interaction.reply({
        content: `❌ Impossible d'envoyer l'embed dans ce salon : ${err.message}`,
        flags: MessageFlags.Ephemeral,
      });
    }
  },
};
