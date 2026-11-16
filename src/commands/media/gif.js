const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const sharp = require('sharp');
const ffmpeg = require('fluent-ffmpeg');
const ffmpegInstaller = require('@ffmpeg-installer/ffmpeg');
const { SlashCommandBuilder, AttachmentBuilder, MessageFlags } = require('discord.js');
const { downloadBuffer } = require('../../utils/http');
const { createLogger } = require('../../logger');

ffmpeg.setFfmpegPath(ffmpegInstaller.path);

const log = createLogger('gif');

// Réglages par niveau de qualité : la clé est le nombre d'images par seconde des vidéos.
// (Un GIF stocke ses délais en centièmes de seconde : 30 fps ≈ 33 fps réels, 50 fps = 2 cs, la limite fiable.)
const PALETTE = 'split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5';
const QUALITIES = {
  15: {
    videoFilter: `fps=15,scale=480:-1:flags=lanczos,${PALETTE}`,
    image: { gif: { colours: 128, effort: 7 } },
  },
  30: {
    videoFilter: `fps=30,scale=480:-1:flags=lanczos,${PALETTE}`,
    image: { gif: { colours: 256, effort: 10, dither: 1 } },
  },
  50: {
    videoFilter: `fps=50,scale=480:-1:flags=lanczos,${PALETTE}`,
    image: { gif: { colours: 256, effort: 10, dither: 1 } },
  },
};
const DEFAULT_QUALITY = '15';

/** Image → GIF selon le niveau de qualité. */
function imageToGif(inputBuffer, quality) {
  return sharp(inputBuffer).gif(quality.image.gif).toBuffer();
}

/**
 * Convertit une vidéo en GIF avec ffmpeg. Les fichiers temporaires vivent dans un
 * dossier dédié, toujours supprimé à la fin (succès ou erreur).
 * @param {Buffer} inputBuffer
 * @param {string} originalName Nom du fichier d'origine (pour conserver l'extension)
 * @param {{ videoFilter: string }} quality
 * @returns {Promise<Buffer>}
 */
async function videoToGif(inputBuffer, originalName, quality) {
  const extension = path.extname(originalName || '');
  const safeExtension = /^\.[a-z0-9]{1,5}$/i.test(extension) ? extension : '';

  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aziz-gif-'));
  try {
    const tempInput = path.join(tempDir, `input${safeExtension}`);
    const tempOutput = path.join(tempDir, 'output.gif');

    await fs.writeFile(tempInput, inputBuffer);

    await new Promise((resolve, reject) => {
      ffmpeg(tempInput)
        .outputOptions(['-vf', quality.videoFilter, '-loop', '0'])
        .toFormat('gif')
        .on('end', resolve)
        .on('error', reject)
        .save(tempOutput);
    });

    return await fs.readFile(tempOutput);
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
}

// /gif fichier — Convertit une image ou une vidéo en fichier GIF
module.exports = {
  data: new SlashCommandBuilder()
    .setName('gif')
    .setDescription('Convertit une image ou une vidéo en GIF')
    .addAttachmentOption((option) =>
      option.setName('fichier').setDescription('Le fichier (image ou vidéo) à convertir').setRequired(true),
    )
    .addStringOption((option) =>
      option
        .setName('qualité')
        .setDescription(`Qualité du GIF en images par seconde (défaut : ${DEFAULT_QUALITY} fps)`)
        .addChoices(
          { name: '15 fps (léger)', value: '15' },
          { name: '30 fps (lourd)', value: '30' },
          { name: '50 fps (très lourd)', value: '50' },
        ),
    ),

  async execute(interaction) {
    const attachment = interaction.options.getAttachment('fichier');
    const quality = QUALITIES[interaction.options.getString('qualité') ?? DEFAULT_QUALITY];

    if (!attachment) {
      return interaction.reply({
        content: "❌ Merci d'envoyer un fichier (image ou vidéo).",
        flags: MessageFlags.Ephemeral,
      });
    }

    const isImage = Boolean(attachment.contentType?.startsWith('image/'));
    const isVideo = Boolean(attachment.contentType?.startsWith('video/'));

    if (!isImage && !isVideo) {
      return interaction.reply({
        content: '❌ Le fichier doit être une image ou une vidéo.',
        flags: MessageFlags.Ephemeral,
      });
    }

    await interaction.deferReply();

    try {
      const inputBuffer = await downloadBuffer(attachment.url);
      const gifBuffer = isImage
        ? await imageToGif(inputBuffer, quality)
        : await videoToGif(inputBuffer, attachment.name, quality);

      const outputName = attachment.name.replace(/\.[^/.]+$/, '') + '.gif';
      const file = new AttachmentBuilder(gifBuffer, { name: outputName });

      await interaction.editReply({ content: '✅ Conversion terminée !', files: [file] });
      log.info(`Conversion effectuée par ${interaction.user.tag}`);
    } catch (err) {
      log.error('Erreur :', err);
      await interaction.editReply({ content: `❌ Échec de la conversion : ${err.message}` });
    }
  },
};
