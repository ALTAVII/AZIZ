// ============================================================
// deploy-commands.js — Enregistrement des commandes slash
// Exécuter UNE FOIS avant de lancer le bot :
//   node deploy-commands.js
// ============================================================

require('dotenv').config();

const { REST, Routes, SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');

const TOKEN     = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const GUILD_ID  = process.env.GUILD_ID;

if (!TOKEN || !CLIENT_ID || !GUILD_ID) {
  console.error('❌ Variables manquantes : DISCORD_TOKEN, CLIENT_ID et GUILD_ID sont requis.');
  process.exit(1);
}

// Définition des commandes slash (Guild)
const commands = [
  // /r [message] — Répondre à l'utilisateur en DM depuis un salon de ticket
  new SlashCommandBuilder()
    .setName('r')
    .setDescription("Répondre à l'utilisateur de ce ticket en DM")
    .addStringOption((option) =>
      option
        .setName('message')
        .setDescription('Le message à envoyer à l\'utilisateur')
        .setRequired(true)
    ),

  // /close — Fermer un ticket
  new SlashCommandBuilder()
    .setName('close')
    .setDescription('Fermer ce ticket et notifier l\'utilisateur'),

  // /musique @user — Rend muet un utilisateur 1 min (admin seulement)
  new SlashCommandBuilder()
    .setName('musique')
    .setDescription('Rend muet un utilisateur pendant 1 minute')
    .addUserOption((option) =>
      option
        .setName('utilisateur')
        .setDescription("L'utilisateur à rendre muet")
        .setRequired(true)
    ),  // /son @user — Envoie "GOTAGA A DIT SON !!!" en DM (admin seulement)
  new SlashCommandBuilder()
    .setName('son')
    .setDescription('Met en sourdine un utilisateur pendant 1 minute')
    .addUserOption((option) =>
      option
        .setName('utilisateur')
        .setDescription("L'utilisateur à notifier")
        .setRequired(true)
    ),  // /rolereact-setup — Crée le panneau de rôles-réactions dans le salon courant
  new SlashCommandBuilder()
    .setName('rolereact-setup')
    .setDescription('Crée le panneau de rôles par jeu dans ce salon'),  // /rolereact-add emoji role label — Ajoute un jeu au panneau
  new SlashCommandBuilder()
    .setName('rolereact-add')
    .setDescription('Ajoute un jeu (emoji + rôle) au panneau de rôles-réactions')
    .addStringOption((option) =>
      option
        .setName('emoji')
        .setDescription('L\'emoji à associer (ex: 🎮)')
        .setRequired(true)
    )
    .addRoleOption((option) =>
      option
        .setName('role')
        .setDescription('Le rôle à attribuer')
        .setRequired(true)
    )
    .addStringOption((option) =>
      option
        .setName('label')
        .setDescription('Le nom du jeu affiché (ex: GTA V)')
        .setRequired(true)
    ),  // /rolereact-remove emoji — Retire un jeu du panneau
  new SlashCommandBuilder()
    .setName('rolereact-remove')
    .setDescription('Retire un jeu du panneau de rôles-réactions')
    .addStringOption((option) =>
      option
        .setName('emoji')
        .setDescription('L\'emoji du jeu à retirer')
        .setRequired(true)
    ),  // /avatar @user — Envoie la photo de profil de l'utilisateur ciblé
  new SlashCommandBuilder()
    .setName('avatar')
    .setDescription('Affiche la photo de profil d\'un utilisateur')
    .addUserOption((option) =>
      option
        .setName('utilisateur')
        .setDescription('L\'utilisateur dont afficher l\'avatar')
        .setRequired(true)
    ),

  // /IPL — Explique ce qu'est un IPL dans GTA V / RAGE MP
  new SlashCommandBuilder()
    .setName('ipl')
    .setDescription('Explique ce qu\'est un IPL dans GTA V / RAGE MP'),

  // /open @user [message] — Ouvrir un ticket vers un utilisateur depuis le serveur
  new SlashCommandBuilder()
    .setName('open')
    .setDescription('Ouvrir un ticket et contacter un utilisateur par DM')
    .addUserOption((option) =>
      option
        .setName('utilisateur')
        .setDescription('L\'utilisateur à contacter')
        .setRequired(true)
    )
    .addStringOption((option) =>
      option
        .setName('message')
        .setDescription('Le message initial à envoyer à l\'utilisateur')
        .setRequired(true)
    ),  // /clear — Vide entièrement le salon en le clonant puis supprimant l'original
  new SlashCommandBuilder()
    .setName('clear')
    .setDescription('Vide entièrement ce salon (clone + suppression de l\'original)'),  // /rappel temps raison — Ping l'auteur dans ce salon une fois le délai écoulé
  new SlashCommandBuilder()
    .setName('rappel')
    .setDescription('Te rappelle quelque chose dans ce salon après un délai')
    .addIntegerOption((option) =>
      option
        .setName('temps')
        .setDescription('Temps en minutes avant le rappel')
        .setRequired(true)
        .setMinValue(1)
    )
    .addStringOption((option) =>
      option
        .setName('raison')
        .setDescription('La raison du rappel')
        .setRequired(true)
    ),
  // /warn @user raison — Avertit un utilisateur en DM (admin seulement)
  new SlashCommandBuilder()
    .setName('warn')
    .setDescription('Avertir un utilisateur par DM')
    .addUserOption((option) =>
      option
        .setName('utilisateur')
        .setDescription('L\'utilisateur à avertir')
        .setRequired(true)
    )
    .addStringOption((option) =>
      option
        .setName('raison')
        .setDescription('La raison de l\'avertissement')
        .setRequired(true)
    ),  // /kick @user raison — Expulse un utilisateur du serveur
  new SlashCommandBuilder()
    .setName('kick')
    .setDescription('Expulse un utilisateur du serveur')
    .addUserOption((option) =>
      option
        .setName('utilisateur')
        .setDescription('L\'utilisateur à expulser')
        .setRequired(true)
    )
    .addStringOption((option) =>
      option
        .setName('raison')
        .setDescription('La raison de l\'expulsion')
        .setRequired(false)
    ),  // /ban @user raison — Bannit un utilisateur du serveur
  new SlashCommandBuilder()
    .setName('ban')
    .setDescription('Bannit un utilisateur du serveur')
    .addUserOption((option) =>
      option
        .setName('utilisateur')
        .setDescription('L\'utilisateur à bannir')
        .setRequired(true)
    )
    .addStringOption((option) =>
      option
        .setName('raison')
        .setDescription('La raison du bannissement')
        .setRequired(false)
    ),  // /unban id raison — Débannit un utilisateur avec son ID
  new SlashCommandBuilder()
    .setName('unban')
    .setDescription('Débannit un utilisateur du serveur (avec son ID)')
    .addStringOption((option) =>
      option
        .setName('id')
        .setDescription('L\'ID de l\'utilisateur à débannir')
        .setRequired(true)
    )
    .addStringOption((option) =>
      option
        .setName('raison')
        .setDescription('La raison du débannissement')
        .setRequired(false)
    ),  // /timeout @user duree raison — Exclut temporairement un utilisateur
  new SlashCommandBuilder()
    .setName('timeout')
    .setDescription('Exclut temporairement un utilisateur (timeout)')
    .addUserOption((option) =>
      option
        .setName('utilisateur')
        .setDescription('L\'utilisateur à mettre en timeout')
        .setRequired(true)
    )
    .addIntegerOption((option) =>
      option
        .setName('duree')
        .setDescription('Durée en minutes')
        .setRequired(true)
        .setMinValue(1)
    )
    .addStringOption((option) =>
      option
        .setName('raison')
        .setDescription('La raison du timeout')
        .setRequired(false)
    ),  // /untimeout @user — Retire le timeout d'un utilisateur
  new SlashCommandBuilder()
    .setName('untimeout')
    .setDescription('Retire le timeout d\'un utilisateur')
    .addUserOption((option) =>
      option
        .setName('utilisateur')
        .setDescription('L\'utilisateur concerné')
        .setRequired(true)
    ),  // /personnalisation — Change le nom, l'avatar ou la bannière du bot (admin seulement)
  new SlashCommandBuilder()
    .setName('personnalisation')
    .setDescription('Changer le nom, l\'avatar ou la bannière du bot'),  // /gif fichier — Convertit une image ou une vidéo en fichier GIF
  new SlashCommandBuilder()
    .setName('gif')
    .setDescription('Convertit une image ou une vidéo en GIF')
    .addAttachmentOption((option) =>
      option
        .setName('fichier')
        .setDescription('Le fichier (image ou vidéo) à convertir')
        .setRequired(true)
    ),
  // /svg fichier — Convertit une image en fichier SVG
  new SlashCommandBuilder()
    .setName('svg')
    .setDescription('Convertit une image en fichier SVG')
    .addAttachmentOption((option) =>
      option
        .setName('fichier')
        .setDescription('L\'image à convertir')
        .setRequired(true)
    ),
  // /embed — Créer un message embed
  new SlashCommandBuilder()
    .setName('embed')
    .setDescription('Crée et envoie un message embed personnalisé')
    .addStringOption((option) =>
      option
        .setName('titre')
        .setDescription("Le titre de l'embed")
        .setRequired(true)
    )
    .addStringOption((option) =>
      option
        .setName('description')
        .setDescription("La description de l'embed (tu peux utiliser \\n pour un retour à la ligne)")
        .setRequired(true)
    )
    .addStringOption((option) =>
      option
        .setName('couleur')
        .setDescription('Couleur hexadécimale (ex: #FF0000) ou nom (défaut: bleu)')
        .setRequired(false)
    )
    .addChannelOption((option) =>
      option
        .setName('salon')
        .setDescription("Le salon où envoyer l'embed (défaut: salon actuel)")
        .setRequired(false)
    ),  // /envoyer salon message — Envoie un message dans un salon défini
  new SlashCommandBuilder()
    .setName('envoyer')
    .setDescription('Envoie un message dans le salon spécifié')
    .addChannelOption((option) =>
      option
        .setName('salon')
        .setDescription('Le salon où envoyer le message')
        .setRequired(true)
    )
    .addStringOption((option) =>
      option
        .setName('message')
        .setDescription('Le message à envoyer')
        .setRequired(true)
    ),  // /info @user — Affiche les informations d'un utilisateur
  new SlashCommandBuilder()
    .setName('info')
    .setDescription("Affiche les informations d'un utilisateur")
    .addUserOption((option) =>
      option
        .setName('utilisateur')
        .setDescription("L'utilisateur dont afficher les informations")
        .setRequired(true)
    ),

  // /infoaziz — Afficher toutes les fonctionnalités d'Aziz
  new SlashCommandBuilder()
    .setName('infoaziz')
    .setDescription('Affiche toutes les fonctionnalités et commandes du bot'),
].map((cmd) => cmd.toJSON());

// Commandes Globales (Accessibles en DM)
const globalCommands = [
  new SlashCommandBuilder()
    .setName('jouer')
    .setDescription('Définir le statut du bot sur un jeu (Valorant, LoL)'),
  new SlashCommandBuilder()
    .setName('stop')
    .setDescription('Réinitialiser le statut du bot (personne ne joue)'),
].map((cmd) => {
  const json = cmd.toJSON();
  // Forcer les contextes (0: Guild, 1: Bot DM, 2: Private Channel)
  json.contexts = [0, 1, 2];
  // Forcer l'installation (0: Serveur, 1: Utilisateur)
  json.integration_types = [0, 1];
  return json;
});

const rest = new REST({ version: '10' }).setToken(TOKEN);

(async () => {
  try {
    console.log('⏳ Enregistrement des commandes slash...');

    // Enregistrement au niveau du serveur (Guild) — instantané
    await rest.put(Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID), {
      body: commands,
    });
    console.log('✅ Commandes de serveur enregistrées avec succès !');

    // Enregistrement global (pour les DMs)
    await rest.put(Routes.applicationCommands(CLIENT_ID), {
      body: globalCommands,
    });
    console.log('✅ Commandes globales (/jouer, /stop) enregistrées avec succès !');

  } catch (err) {
    console.error('❌ Erreur lors de l\'enregistrement des commandes :', err);
    process.exit(1);
  }
})();
