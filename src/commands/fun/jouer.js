const { SlashCommandBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');
const playing = require('../../services/playing');
const { createLogger } = require('../../logger');

const log = createLogger('jouer');

const ONE_HOUR_MS = 3600 * 1000;
const CHECK_REPLY_MS = 120_000;

/**
 * Après 1 heure, demande en DM si le joueur est toujours en jeu ; sans réponse
 * sous 2 minutes, le statut du bot est réinitialisé.
 * @param {import('discord.js').Client} client
 * @param {string} userId
 * @param {object} session La session qui a planifié ce rappel
 */
async function checkStillPlaying(client, userId, session) {
  try {
    const user = await client.users.fetch(userId);
    if (!user) return;
    const dmChannel = await user.createDM();

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`stillplaying-yes-${userId}`)
        .setLabel('Toujours en jeu')
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(`stillplaying-no-${userId}`).setLabel("J'ai fini").setStyle(ButtonStyle.Danger),
    );

    const checkMsg = await dmChannel.send({
      content: `<@${userId}>, es-tu toujours en jeu ? (Sans réponse d'ici 2 minutes, je réinitialise la bio)`,
      components: [row],
    });

    // Ne réinitialise le statut que si c'est toujours cette session qui est active
    // (évite d'écraser la partie de quelqu'un d'autre lancée entre-temps).
    const resetIfStillCurrent = () => {
      if (playing.get() === session) {
        playing.clear();
        client.user.setActivity(null);
      }
    };

    const filter = (i) => i.customId.startsWith('stillplaying-') && i.user.id === userId;
    try {
      const collected = await checkMsg.awaitMessageComponent({ filter, time: CHECK_REPLY_MS });
      if (collected.customId.includes('-yes-')) {
        await collected.update({ content: "✅ D'accord, bon jeu !", components: [] });
      } else {
        await collected.update({ content: '✅ Bio réinitialisée. Merci !', components: [] });
        resetIfStillCurrent();
      }
    } catch {
      resetIfStillCurrent();
      await checkMsg
        .edit({ content: 'Le temps est écoulé, la bio a été réinitialisée.', components: [] })
        .catch((err) => log.debug(`Édition du message de rappel impossible : ${err.message}`));
    }
  } catch (err) {
    log.error('Erreur pendant la vérification "toujours en jeu" :', err);
  }
}

/**
 * Bouton "playgame-<jeu>-<userId>" : définit le statut du bot sur le jeu choisi.
 * @param {import('discord.js').ButtonInteraction} interaction
 * @param {string} type Identifiant du jeu (valorant | lol)
 */
async function handlePlayGameButton(interaction, type) {
  const { client } = interaction;
  const current = playing.get();

  if (current && current.userId !== interaction.user.id) {
    try {
      const playingUser = await client.users.fetch(current.userId);
      await playingUser.send(`${interaction.user.username} a demandé à jouer, je l'ai envoyée se faire voir...`);
    } catch (err) {
      log.error("Erreur lors de l'envoi du DM au joueur en cours :", err);
    }
    return interaction.reply({
      content: `Tu sais pas lire ? ${current.username} est déjà en train de jouer, tire toi !`,
      flags: MessageFlags.Ephemeral,
    });
  }

  const gameName = type === 'valorant' ? 'Valorant' : 'League of Legends';

  playing.clear(); // annule un éventuel rappel précédent du même joueur
  const session = {
    userId: interaction.user.id,
    username: interaction.user.username,
    gameName,
    timeoutId: null,
  };
  playing.set(session);

  client.user.setActivity({ name: gameName, type: 0, state: `Joué par ${interaction.user.username}` });

  await interaction.update({
    content: `✅ Ton jeu a été défini sur **${gameName}**. Je te recontacterai dans 1 heure !`,
    components: [],
  });

  session.timeoutId = setTimeout(() => checkStillPlaying(client, session.userId, session), ONE_HOUR_MS);
}

// /jouer — Commande globale (accessible aussi en DM)
module.exports = {
  global: true,
  data: new SlashCommandBuilder()
    .setName('jouer')
    .setDescription('Définir le statut du bot sur un jeu (Valorant, LoL)'),

  buttons: { playgame: handlePlayGameButton },

  async execute(interaction) {
    const current = playing.get();
    if (current) {
      return interaction.reply({
        content: `Quelqu'un est déjà en train de jouer avec le jeu ${current.gameName} (Utilisateur: ${current.username}).`,
        flags: MessageFlags.Ephemeral,
      });
    }

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`playgame-valorant-${interaction.user.id}`)
        .setLabel('Valorant')
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(`playgame-lol-${interaction.user.id}`)
        .setLabel('League of Legends')
        .setStyle(ButtonStyle.Primary),
    );

    await interaction.reply({
      content: 'Choisis le jeu auquel tu vas jouer :',
      components: [row],
      flags: MessageFlags.Ephemeral,
    });
  },
};
