// ============================================================
// voiceRestriction.js — Restriction vocale temporaire (/musique, /son)
// Applique un mute ou un deafen serveur, puis le lève automatiquement.
// ============================================================

const { MessageFlags } = require('discord.js');
const { createLogger } = require('../logger');

const DURATION_MS = 60 * 1000;

/**
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {object} options
 * @param {string} options.name Nom de la commande (portée des logs)
 * @param {'mute' | 'deaf'} options.property Propriété vocale à modifier
 * @param {string} options.failText Fin de la phrase d'échec ("rendre muet" / "rendre sourd")
 * @param {(tag: string) => string} options.successText Message de confirmation
 * @param {string} options.startLog Libellé du log au début
 * @param {string} options.endLog Libellé du log à la levée automatique
 */
async function applyTemporaryVoiceRestriction(
  interaction,
  { name, property, failText, successText, startLog, endLog },
) {
  const log = createLogger(name);
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const targetUser = interaction.options.getUser('utilisateur');
  const guild = interaction.guild;
  if (!guild) return interaction.editReply({ content: '❌ Cette commande fonctionne uniquement sur un serveur.' });

  let member;
  try {
    member = await guild.members.fetch(targetUser.id);
  } catch {
    return interaction.editReply({ content: `❌ Impossible de trouver **${targetUser.tag}** sur le serveur.` });
  }

  try {
    await member.edit({ [property]: true });
  } catch {
    return interaction.editReply({
      content: `❌ Impossible de ${failText} **${targetUser.tag}** (permissions insuffisantes ou utilisateur hors vocal ?).`,
    });
  }

  await interaction.editReply({ content: successText(targetUser.tag) });
  log.info(`${targetUser.tag} ${startLog} par ${interaction.user.tag}`);

  // Lever la restriction automatiquement après 60 secondes
  setTimeout(async () => {
    try {
      await member.edit({ [property]: false });
      log.info(`${targetUser.tag} ${endLog}`);
    } catch (err) {
      // L'utilisateur a peut-être quitté le vocal entre-temps
      log.debug(`Levée de la restriction impossible pour ${targetUser.tag} : ${err.message}`);
    }
  }, DURATION_MS);
}

module.exports = { applyTemporaryVoiceRestriction };
