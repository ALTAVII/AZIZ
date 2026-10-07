const sharp = require('sharp');
const potrace = require('potrace');
const { SlashCommandBuilder, AttachmentBuilder, MessageFlags } = require('discord.js');
const { downloadBuffer } = require('../../utils/http');
const { createLogger } = require('../../logger');

const log = createLogger('svg');

/**
 * @param {Buffer} pngBuffer
 * @returns {Promise<string>}
 */
function traceToSvg(pngBuffer) {
  return new Promise((resolve, reject) => {
    potrace.trace(pngBuffer, (err, svg) => (err ? reject(err) : resolve(svg)));
  });
}

// /svg fichier — Convertit une image en fichier SVG
module.exports = {
  data: new SlashCommandBuilder()
    .setName('svg')
    .setDescription('Convertit une image en fichier SVG')
    .addAttachmentOption((option) => option.setName('fichier').setDescription("L'image à convertir").setRequired(true)),

  async execute(interaction) {
    const attachment = interaction.options.getAttachment('fichier');

    if (!attachment) {
      return interaction.reply({ content: "❌ Merci d'envoyer une image.", flags: MessageFlags.Ephemeral });
    }

    if (!attachment.contentType?.startsWith('image/')) {
      return interaction.reply({ content: '❌ Le fichier doit être une image.', flags: MessageFlags.Ephemeral });
    }

    await interaction.deferReply();

    try {
      const inputBuffer = await downloadBuffer(attachment.url);

      // Convertir l'image en PNG avec sharp (potrace préfère ça ou les bitmaps purs)
      const pngBuffer = await sharp(inputBuffer).png().toBuffer();
      const svgString = await traceToSvg(pngBuffer);

      const outputName = attachment.name.replace(/\.[^/.]+$/, '') + '.svg';
      const file = new AttachmentBuilder(Buffer.from(svgString), { name: outputName });

      await interaction.editReply({ content: '✅ Conversion terminée !', files: [file] });
      log.info(`Conversion effectuée par ${interaction.user.tag}`);
    } catch (err) {
      log.error('Erreur :', err);
      await interaction.editReply({ content: `❌ Échec de la conversion : ${err.message}` });
    }
  },
};
