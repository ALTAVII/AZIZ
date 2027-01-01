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
// La conversion se fait en deux passes (palette puis GIF) pour ne pas garder toutes les images en mémoire,
// ce qui provoquait un SIGKILL (manque de RAM) sur les vidéos longues.
const MAX_VIDEO_SECONDS = 15;
// Taille maximale du GIF envoyé. Au-delà, on réduit la largeur puis les fps et on recommence.
const MAX_GIF_BYTES = 10 * 1000 * 1000;
const VIDEO_WIDTH = 480;
const MIN_WIDTH = 120;
const MIN_FPS = 5;
const QUALITIES = {
  15: {
    fps: 15,
    image: { gif: { colours: 128, effort: 7 } },
  },
  30: {
    fps: 30,
    image: { gif: { colours: 256, effort: 10, dither: 1 } },
  },
  50: {
    fps: 50,
    image: { gif: { colours: 256, effort: 10, dither: 1 } },
  },
};
const DEFAULT_QUALITY = '15';

/**
 * Réencode en réduisant la largeur (puis les fps) jusqu'à passer sous MAX_GIF_BYTES.
 * @param {(settings: { width: number, fps: number }) => Promise<Buffer>} encode
 * @param {{ width: number, fps: number }} initial
 * @returns {Promise<Buffer>}
 */
async function fitUnderLimit(encode, { width, fps }) {
  for (;;) {
    const gif = await encode({ width, fps });
    if (gif.length <= MAX_GIF_BYTES) return gif;

    if (width > MIN_WIDTH) {
      // La taille varie à peu près comme la surface, avec 10 % de marge.
      const ratio = Math.sqrt(MAX_GIF_BYTES / gif.length) * 0.9;
      width = Math.max(MIN_WIDTH, Math.floor(width * ratio));
    } else if (fps > MIN_FPS) {
      fps = Math.max(MIN_FPS, Math.floor(fps / 2));
    } else {
      throw new Error('impossible de descendre sous 10 Mo, essaie un fichier plus court ou plus petit.');
    }
  }
}

/** Image → GIF selon le niveau de qualité. */
async function imageToGif(inputBuffer, quality) {
  const { width } = await sharp(inputBuffer).metadata();
  return fitUnderLimit(
    (settings) =>
      sharp(inputBuffer).resize({ width: settings.width, withoutEnlargement: true }).gif(quality.image.gif).toBuffer(),
    { width, fps: MIN_FPS },
  );
}

/**
 * Convertit une vidéo en GIF avec ffmpeg. Les fichiers temporaires vivent dans un
 * dossier dédié, toujours supprimé à la fin (succès ou erreur).
 * @param {Buffer} inputBuffer
 * @param {string} originalName Nom du fichier d'origine (pour conserver l'extension)
 * @param {{ fps: number }} quality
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

    const tempPalette = path.join(tempDir, 'palette.png');
    const run = (command) => new Promise((resolve, reject) => command.on('end', resolve).on('error', reject).run());

    const encode = async ({ width, fps }) => {
      const scaleFilter = `fps=${fps},scale=${width}:-1:flags=lanczos`;

      // Passe 1 : génération de la palette
      await run(
        ffmpeg(tempInput)
          .outputOptions([
            '-y',
            '-t',
            String(MAX_VIDEO_SECONDS),
            '-vf',
            `${scaleFilter},palettegen=stats_mode=diff`,
            '-threads',
            '1',
            '-frames:v',
            '1',
            '-update',
            '1',
          ])
          .output(tempPalette),
      );

      // Passe 2 : création du GIF avec la palette
      await run(
        ffmpeg(tempInput)
          .input(tempPalette)
          .complexFilter(`[0:v]${scaleFilter}[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=5`)
          .outputOptions(['-y', '-t', String(MAX_VIDEO_SECONDS), '-loop', '0', '-threads', '1'])
          .toFormat('gif')
          .output(tempOutput),
      );

      return fs.readFile(tempOutput);
    };

    return await fitUnderLimit(encode, { width: VIDEO_WIDTH, fps: quality.fps });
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
