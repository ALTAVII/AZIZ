// ============================================================
// index.js — Bot Discord "Dictature de l'Élite Support"
// Système de tickets par message privé (DM)
// ============================================================

require('dotenv').config();
require('./deploy-commands.js'); // Déploie les commandes slash à chaque démarrage

const {
  Client,
  GatewayIntentBits,
  Partials,
  EmbedBuilder,
  PermissionFlagsBits,
  ChannelType,
  MessageFlags,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  AttachmentBuilder,
} = require('discord.js');

const sharp = require('sharp');
const ffmpeg = require('fluent-ffmpeg');
const ffmpegInstaller = require('@ffmpeg-installer/ffmpeg');
ffmpeg.setFfmpegPath(ffmpegInstaller.path);
const potrace = require('potrace');
const express = require('express');
const fs = require('fs');
const path = require('path');

// ── Configuration ────────────────────────────────────────────
const DISCORD_TOKEN      = process.env.DISCORD_TOKEN;
const GUILD_ID           = process.env.GUILD_ID;
const STAFF_ROLE_ID      = process.env.STAFF_ROLE_ID;
const TICKET_CATEGORY_ID = process.env.TICKET_CATEGORY_ID || null;
// Utilisateur à mentionner à l'ouverture d'un ticket (au lieu du rôle entier)
const NOTIFY_USER_ID     = process.env.NOTIFY_USER_ID || null;
const PORT               = process.env.PORT || 3000;

const TICKETS_FILE = path.join(__dirname, 'tickets.json');
const ROLE_REACTIONS_FILE = path.join(__dirname, 'roleReactions.json');
const LOG_CONFIG_FILE = path.join(__dirname, 'logConfig.json');

// ── Keep-alive Express (pour UptimeRobot ou autre ping externe) ──
// Configurez UptimeRobot pour pinger l'URL de ce Repl toutes les 5 min
// afin que le bot reste actif en permanence.
const app = express();

app.use(express.json());
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*'); // Permet au dashboard d'appeler cette API
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }
  next();
});

app.get('/', (req, res) => res.send('Bot actif ✅'));

// ── Route OAuth2 (Dashboard) ─────────────────────────────────
app.post('/api/auth/discord', async (req, res) => {
  const code = req.body.code;
  if (!code) {
    return res.status(400).json({ error: 'Aucun code fourni' });
  }

  console.log(`[OAuth2] Code reçu depuis le Dashboard : ${code}`);

  try {
    const params = new URLSearchParams({
      client_id: process.env.CLIENT_ID || process.env.DISCORD_CLIENT_ID,
      client_secret: process.env.DISCORD_CLIENT_SECRET,
      grant_type: 'authorization_code',
      code: code,
      redirect_uri: req.body.redirectUri || process.env.DASHBOARD_CALLBACK_URL
    });

    const tokenResponse = await fetch('https://discord.com/api/oauth2/token', {
      method: 'POST',
      body: params,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded'
      }
    });

    if (!tokenResponse.ok) {
      const errorData = await tokenResponse.text();
      console.error('[OAuth2] Erreur Token:', errorData);
      return res.status(tokenResponse.status).json({ error: 'Échec de l\'échange du token' });
    }

    const tokenData = await tokenResponse.json();
    
    // Fetch user info
    const userResponse = await fetch('https://discord.com/api/users/@me', {
      headers: {
        authorization: `${tokenData.token_type} ${tokenData.access_token}`
      }
    });

    if (!userResponse.ok) {
      console.error('[OAuth2] Erreur fetch user:', await userResponse.text());
      return res.status(userResponse.status).json({ error: 'Échec de la récupération des infos utilisateur' });
    }

    const userData = await userResponse.json();
    
    // Vérification du rôle requis
    const REQUIRED_ROLE = '1523716970376200223';
    try {
      const memberResponse = await fetch(`https://discord.com/api/guilds/${GUILD_ID}/members/${userData.id}`, {
        headers: {
          authorization: `Bot ${DISCORD_TOKEN}`
        }
      });
      
      if (!memberResponse.ok) {
        return res.status(403).json({ error: "Vous n'êtes pas sur le serveur Discord requis." });
      }
      
      const memberData = await memberResponse.json();
      if (!memberData.roles.includes(REQUIRED_ROLE)) {
        return res.status(403).json({ error: "Accès refusé : vous n'avez pas le rôle requis pour accéder au pannel." });
      }
    } catch (err) {
      console.error('[OAuth2] Erreur vérification rôle:', err);
      return res.status(500).json({ error: 'Erreur lors de la vérification de vos permissions' });
    }
    
    const avatarUrl = userData.avatar 
      ? `https://cdn.discordapp.com/avatars/${userData.id}/${userData.avatar}.png`
      : `https://cdn.discordapp.com/embed/avatars/${userData.discriminator ? userData.discriminator % 5 : (BigInt(userData.id) >> 22n) % 6n}.png`;

    return res.json({ 
      id: userData.id,
      username: userData.username, 
      avatarUrl: avatarUrl,
      token: tokenData.access_token
    });
  } catch (err) {
    console.error('[OAuth2] Erreur:', err);
    return res.status(500).json({ error: 'Erreur interne du serveur' });
  }
});

// --- Middleware d'authentification pour le dashboard ---
async function verifyDashboardAuth(req, res, next) {
  const token = req.headers.authorization;
  if (!token) return res.status(401).json({ error: "Non autorisé" });
  
  try {
    const userRes = await fetch('https://discord.com/api/users/@me', {
      headers: { authorization: `Bearer ${token}` }
    });
    if (!userRes.ok) return res.status(401).json({ error: "Token invalide ou expiré" });
    const user = await userRes.json();
    
    // Vérification du rôle
    const memberRes = await fetch(`https://discord.com/api/guilds/${GUILD_ID}/members/${user.id}`, {
      headers: { authorization: `Bot ${DISCORD_TOKEN}` }
    });
    if (!memberRes.ok) return res.status(403).json({ error: "Non autorisé sur le serveur" });
    const member = await memberRes.json();
    if (!member.roles.includes('1523716970376200223')) {
       return res.status(403).json({ error: "Accès refusé" });
    }
    
    req.user = user;
    next();
  } catch(e) {
    console.error('[Auth Middleware] Erreur:', e);
    res.status(500).json({ error: "Erreur serveur" });
  }
}

// --- Routes de gestion (Dashboard) ---
app.get('/api/bans', verifyDashboardAuth, async (req, res) => {
  try {
    const guild = await client.guilds.fetch(GUILD_ID);
    const bans = await guild.bans.fetch();
    
    // Ne garder que les bans effectués via la commande /ban du bot (qui commencent par 'Banni par ')
    const botBans = bans.filter(ban => ban.reason && ban.reason.startsWith('Banni par '));
    
    const banList = botBans.map(ban => ({
      userId: ban.user.id,
      username: ban.user.username,
      avatar: ban.user.displayAvatarURL(),
      reason: ban.reason
    }));
    res.json(banList);
  } catch (error) {
    console.error('[API Bans] Erreur fetch bans:', error);
    res.status(500).json({ error: "Impossible de récupérer les bans" });
  }
});

app.delete('/api/bans/:id', verifyDashboardAuth, async (req, res) => {
  try {
    const guild = await client.guilds.fetch(GUILD_ID);
    await guild.members.unban(req.params.id, `Débanni via le Dashboard par ${req.user.username}`);
    res.json({ success: true });
  } catch (error) {
    console.error('[API Bans] Erreur unban:', error);
    res.status(500).json({ error: "Impossible de débannir l'utilisateur" });
  }
});

// --- Role Reactions API ---
app.get('/api/rolereacts', verifyDashboardAuth, (req, res) => {
  res.json(loadRoleReactions());
});

app.post('/api/rolereacts/setup', verifyDashboardAuth, async (req, res) => {
  try {
    const { channelId } = req.body;
    const channel = await client.channels.fetch(channelId);
    if (!channel) return res.status(404).json({ error: "Salon introuvable" });

    const config = loadRoleReactions();
    config.channelId = channelId;
    
    const embed = buildRoleReactEmbed(config);
    const message = await channel.send({ embeds: [embed] });
    config.messageId = message.id;
    
    saveRoleReactions(config);

    // Réagir avec les emojis existants
    for (const emoji of Object.keys(config.roles)) {
      try { await message.react(emoji); } catch (e) {}
    }

    res.json(config);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Impossible de configurer le panneau" });
  }
});

app.post('/api/rolereacts/roles', verifyDashboardAuth, async (req, res) => {
  try {
    const { emoji, roleId, label } = req.body;
    const config = loadRoleReactions();
    
    if (!config.messageId || !config.channelId) {
      return res.status(400).json({ error: "Aucun panneau configuré. Veuillez d'abord setup le panneau." });
    }

    config.roles[emoji] = { roleId, label };
    saveRoleReactions(config);

    const channel = await client.channels.fetch(config.channelId);
    const message = await channel.messages.fetch(config.messageId);
    await message.edit({ embeds: [buildRoleReactEmbed(config)] });
    await message.react(emoji);

    res.json(config);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Erreur lors de l'ajout" });
  }
});

app.delete('/api/rolereacts/roles', verifyDashboardAuth, async (req, res) => {
  try {
    const { emoji } = req.body;
    const config = loadRoleReactions();
    
    if (config.roles[emoji]) {
      delete config.roles[emoji];
      saveRoleReactions(config);
      
      if (config.channelId && config.messageId) {
        try {
          const channel = await client.channels.fetch(config.channelId);
          const message = await channel.messages.fetch(config.messageId);
          await message.edit({ embeds: [buildRoleReactEmbed(config)] });
          const reaction = message.reactions.cache.get(emoji);
          if (reaction) await reaction.remove();
        } catch (e) {
          console.error("Panneau introuvable pour maj suppression");
        }
      }
    }
    res.json(config);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Erreur lors de la suppression" });
  }
});

// --- Guild Data API (for dropdowns) ---
app.get('/api/guild/channels', verifyDashboardAuth, async (req, res) => {
  try {
    const guild = await client.guilds.fetch(GUILD_ID);
    const channels = guild.channels.cache.filter(c => c.type === 0); // 0 = GUILD_TEXT
    const list = channels.map(c => ({ id: c.id, name: c.name }));
    res.json(list);
  } catch (e) {
    res.status(500).json({ error: "Impossible de récupérer les salons" });
  }
});

app.get('/api/guild/roles', verifyDashboardAuth, async (req, res) => {
  try {
    const guild = await client.guilds.fetch(GUILD_ID);
    const roles = guild.roles.cache.map(r => ({ id: r.id, name: r.name, color: r.hexColor }));
    // Sort roles by position (highest first) if desired, but this is fine.
    res.json(roles);
  } catch (e) {
    res.status(500).json({ error: "Impossible de récupérer les rôles" });
  }
});

app.listen(PORT, () => console.log(`[Serveur HTTP] Démarré sur le port ${PORT}`));

// Variable globale pour suivre qui joue
let currentPlayingUser = null;

// ── Chargement / sauvegarde des tickets ─────────────────────
/**
 * Charge la correspondance { userId: channelId } depuis tickets.json
 * @returns {Object}
 */
function loadTickets() {
  try {
    const data = fs.readFileSync(TICKETS_FILE, 'utf-8');
    return JSON.parse(data);
  } catch {
    return {};
  }
}

/**
 * Sauvegarde la correspondance { userId: channelId } dans tickets.json
 * @param {Object} tickets
 */
function saveTickets(tickets) {
  fs.writeFileSync(TICKETS_FILE, JSON.stringify(tickets, null, 2), 'utf-8');
}

// ── Chargement / sauvegarde des rôles-réactions ─────────────
/**
 * Structure : { channelId, messageId, roles: { emoji: { roleId, label } } }
 * @returns {Object}
 */
function loadRoleReactions() {
  try {
    const data = fs.readFileSync(ROLE_REACTIONS_FILE, 'utf-8');
    return JSON.parse(data);
  } catch {
    return { channelId: null, messageId: null, roles: {} };
  }
}

/**
 * @param {Object} config
 */
function saveRoleReactions(config) {
  fs.writeFileSync(ROLE_REACTIONS_FILE, JSON.stringify(config, null, 2), 'utf-8');
}

// ── Salon de logs ────────────────────────────────────────────
/**
 * Charge la configuration du salon de logs (logConfig.json).
 * @returns {{ logChannelId: string | null }}
 */
function loadLogConfig() {
  try {
    const data = fs.readFileSync(LOG_CONFIG_FILE, 'utf-8');
    return JSON.parse(data);
  } catch {
    return { logChannelId: null };
  }
}

/**
 * Sauvegarde la configuration du salon de logs (logConfig.json).
 * @param {Object} config
 */
function saveLogConfig(config) {
  fs.writeFileSync(LOG_CONFIG_FILE, JSON.stringify(config, null, 2), 'utf-8');
}

/**
 * Construit l'embed listant les jeux disponibles et leur emoji.
 * @param {Object} config
 * @returns {EmbedBuilder}
 */
function buildRoleReactEmbed(config) {
  const entries = Object.entries(config.roles);
  const description = entries.length
    ? entries.map(([emoji, data]) => `${emoji}  —  **${data.label}**`).join('\n')
    : 'Aucun jeu configuré pour le moment.';

  return new EmbedBuilder()
    .setTitle('🎮 Rôles par jeu')
    .setDescription(`Réagis avec l'emoji correspondant à un jeu pour obtenir le rôle associé (et retire ta réaction pour le retirer) !\n\n${description}`)
    .setColor(0x5865f2);
}

// ── Client Discord ────────────────────────────────────────────
// En discord.js v14, MessageContent est un intent PRIVILÉGIÉ requis pour
// lire le contenu des messages dans les salons de serveur. Pour les DMs,
// le contenu est fourni automatiquement sans cet intent.
// Ce bot ne lit que les DMs entrants → on n'a pas besoin de MessageContent.
// Si tu veux activer cet intent plus tard (pour des commandes en serveur),
// active-le dans : discord.com/developers → ton app → Bot → Privileged Gateway Intents
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildVoiceStates, // Requis pour mute/unmute vocal
    GatewayIntentBits.GuildMessageReactions, // Requis pour les rôles-réactions
    GatewayIntentBits.DirectMessages,
    GatewayIntentBits.MessageContent, // Intent privilégié — activer dans le portail développeur Discord
  ],
  // Les Partials sont nécessaires pour recevoir les DMs et réactions sur d'anciens messages en v14
  partials: [Partials.Channel, Partials.Message, Partials.Reaction, Partials.User],
});

// ── Utilitaires ───────────────────────────────────────────────
/**
 * Nettoie le pseudo de l'utilisateur pour l'utiliser comme nom de salon
 * @param {string} username
 * @returns {string}
 */
function cleanUsername(username) {
  return username
    .toLowerCase()
    .replace(/[^a-z0-9-_]/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 32);
}

/**
 * Construit l'embed de style "Dictature de l'Élite Support"
 * @param {string} description — texte du corps de l'embed
 * @param {string} botAvatarURL — URL de l'avatar du bot
 * @returns {EmbedBuilder}
 */
function buildSupportEmbed(description, botAvatarURL) {
  return new EmbedBuilder()
    .setAuthor({
      name: "Aziz",
      iconURL: botAvatarURL,
    })
    .setColor(0x8B0000) // Rouge bordeaux
    .setDescription(description);
}

// ── Création d'un ticket ──────────────────────────────────────
/**
 * Crée un salon de ticket dans la catégorie dédiée, envoie
 * le message récapitulatif au staff, et confirme à l'utilisateur en DM.
 *
 * @param {import('discord.js').Message} dmMessage — message DM reçu
 * @param {import('discord.js').Guild} guild
 * @param {Object} tickets — objet tickets en mémoire
 */
async function createTicket(dmMessage, guild, tickets) {
  const user = dmMessage.author;

  // 1. Trouver ou créer la catégorie "▬▬▬🎫 Tickets ▬▬▬"
  let category;
  if (TICKET_CATEGORY_ID) {
    category = guild.channels.cache.get(TICKET_CATEGORY_ID);
  }
  if (!category) {
    category = guild.channels.cache.find(
      (c) => c.type === ChannelType.GuildCategory && c.name === '🎫 Tickets'
    );
  }
  if (!category) {
    category = await guild.channels.create({
      name: '🎫 Tickets',
      type: ChannelType.GuildCategory,
      permissionOverwrites: [
        {
          id: guild.roles.everyone,
          deny: [PermissionFlagsBits.ViewChannel],
        },
        {
          id: STAFF_ROLE_ID,
          allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages],
        },
        {
          id: client.user.id,
          allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages],
        },
      ],
    });
  }

  // 2. Créer le salon textuel privé dans la catégorie
  const channelName = `ticket-${cleanUsername(user.username)}`;
  const ticketChannel = await guild.channels.create({
    name: channelName,
    type: ChannelType.GuildText,
    parent: category.id,
    permissionOverwrites: [
      {
        id: guild.roles.everyone,
        deny: [PermissionFlagsBits.ViewChannel],
      },
      {
        id: STAFF_ROLE_ID,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory],
      },
      {
        id: client.user.id,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory],
      },
    ],
  });

  // 3. Envoyer le récapitulatif dans le salon du ticket
  const recapEmbed = new EmbedBuilder()
    .setColor(0x8B0000)
    .setTitle('📩 Nouveau ticket')
    .addFields(
      { name: 'Utilisateur', value: `<@${user.id}> (${user.tag})` },
      { name: 'Message', value: dmMessage.content || '*(aucun contenu texte)*' }
    )
    .setTimestamp();

  await ticketChannel.send({
    content: `${NOTIFY_USER_ID ? `<@${NOTIFY_USER_ID}>` : `<@&${STAFF_ROLE_ID}>`} — Nouveau ticket de <@${user.id}>`,
    embeds: [recapEmbed],
  });

  // 4. Stocker l'association userId → channelId
  tickets[user.id] = ticketChannel.id;
  saveTickets(tickets);

  // 5. Répondre à l'utilisateur en DM avec l'embed de confirmation
  const confirmEmbed = buildSupportEmbed(
    'Salut !\nMerci pour ton message.\nCelui-ci a été transféré au Staff, s\'il contient des informations manquantes, merci de les compléter.',
    client.user.displayAvatarURL()
  );

  try {
    await user.send({ embeds: [confirmEmbed] });
  } catch (err) {
    console.error(`[createTicket] Impossible d'envoyer le DM de confirmation à ${user.tag}:`, err.message);
  }

  console.log(`[createTicket] Ticket créé : ${channelName} pour ${user.tag}`);
}

// ── Relay d'un message DM vers le salon existant ─────────────
/**
 * Relaie un message DM d'un utilisateur ayant déjà un ticket ouvert
 * vers le salon correspondant.
 *
 * @param {import('discord.js').Message} dmMessage
 * @param {import('discord.js').Guild} guild
 * @param {string} channelId
 */
async function relayMessageToChannel(dmMessage, guild, channelId) {
  const user = dmMessage.author;
  const channel = guild.channels.cache.get(channelId);

  if (!channel) {
    console.warn(`[relayMessage] Salon introuvable pour l'utilisateur ${user.tag} (channelId: ${channelId})`);
    return false;
  }

  const relayEmbed = new EmbedBuilder()
    .setColor(0x2b2d31)
    .setAuthor({
      name: `📩 ${user.tag}`,
      iconURL: user.displayAvatarURL({ dynamic: true }),
    })
    .setDescription(dmMessage.content || '*(aucun contenu texte)*')
    .setTimestamp();

  await channel.send({ embeds: [relayEmbed] });
  console.log(`[relayMessage] Message de ${user.tag} relayé dans #${channel.name}`);
  return true;
}

// ── Commande /r — répondre à l'utilisateur en DM ─────────────
/**
 * Gère la commande slash "/r" : envoie un DM à l'utilisateur du ticket
 * et confirme l'envoi dans le salon.
 *
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {Object} tickets
 */
async function handleReplyCommand(interaction, tickets) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const channel = interaction.channel;

  // Vérifier que la commande est utilisée dans un salon de ticket
  const userId = Object.keys(tickets).find((id) => tickets[id] === channel.id);
  if (!userId) {
    return interaction.editReply({ content: '❌ Cette commande ne peut être utilisée que dans un salon de ticket.' });
  }

  const messageText = interaction.options.getString('message');

  // Récupérer l'utilisateur Discord
  let targetUser;
  try {
    targetUser = await client.users.fetch(userId);
  } catch {
    return interaction.editReply({ content: '❌ Impossible de récupérer l\'utilisateur lié à ce ticket.' });
  }

  // Récupérer le membre dans le serveur pour avoir son rôle et pseudo
  let moderatorLabel = interaction.user.username;
  try {
    const guild = client.guilds.cache.get(GUILD_ID);
    const member = await guild.members.fetch(interaction.user.id);
    const displayName = member.displayName;
    // Rôle le plus élevé (hors @everyone)
    const topRole = member.roles.cache
      .filter((r) => r.name !== '@everyone')
      .sort((a, b) => b.position - a.position)
      .first();
    const roleLabel = topRole ? topRole.name : null;
    moderatorLabel = roleLabel
      ? `**(${roleLabel}) ${displayName}**`
      : `**${displayName}**`;
  } catch {
    moderatorLabel = `**${interaction.user.username}**`;
  }

  try {
    await targetUser.send({ content: `${moderatorLabel} : ${messageText}` });

    // Confirmer dans le salon du ticket avec un simple message texte
    await channel.send({ content: `${moderatorLabel} : ${messageText}` });
    await interaction.editReply({ content: '✅ Message envoyé avec succès.' });
  } catch (err) {
    // Avertir si le DM n'a pas pu être livré
    const errorEmbed = new EmbedBuilder()
      .setColor(0xed4245)
      .setDescription(`⚠️ Impossible d'envoyer le DM à **${targetUser.tag}** (DMs fermés ou bot bloqué).`)
      .setTimestamp();

    await channel.send({ embeds: [errorEmbed] });
    await interaction.editReply({ content: '⚠️ Le message n\'a pas pu être délivré à l\'utilisateur.' });
  }
}

// ── Commande /close — fermer un ticket ───────────────────────
/**
 * Gère la commande slash "/close" : notifie l'utilisateur, supprime
 * l'association et supprime le salon du ticket.
 *
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {Object} tickets
 */
async function closeTicket(interaction, tickets) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const channel = interaction.channel;

  const userId = Object.keys(tickets).find((id) => tickets[id] === channel.id);
  if (!userId) {
    return interaction.editReply({ content: '❌ Ce salon n\'est pas un ticket actif.' });
  }

  // Notifier l'utilisateur en DM
  let targetUser;
  try {
    targetUser = await client.users.fetch(userId);
    const closeEmbed = buildSupportEmbed(
      'Ton ticket a été fermé par le Staff.\nSi tu as d\'autres questions, n\'hésite pas à nous contacter à nouveau.',
      client.user.displayAvatarURL()
    );
    await targetUser.send({ embeds: [closeEmbed] });
  } catch {
    console.warn(`[closeTicket] DM de fermeture non livré à l'userId ${userId}`);
  }

  // Supprimer l'association du stockage
  delete tickets[userId];
  saveTickets(tickets);

  // Confirmer puis supprimer le salon après un court délai
  await interaction.editReply({ content: '✅ Ticket fermé. Le salon sera supprimé dans 5 secondes.' });

  setTimeout(async () => {
    try {
      await channel.delete('Ticket fermé par le Staff');
    } catch (err) {
      console.error('[closeTicket] Erreur lors de la suppression du salon:', err.message);
    }
  }, 5000);

  console.log(`[closeTicket] Ticket fermé pour userId ${userId} par ${interaction.user.tag}`);
}

// ── Événements Discord ────────────────────────────────────────

client.once('ready', async () => {
  console.log(`[Bot] Connecté en tant que ${client.user.tag}`);
  console.log(`[Bot] Prêt ! Guild cible : ${GUILD_ID}`);
  await checkAndAnnounceNouveaute();
});

// Réception des messages (DMs uniquement)
client.on('messageCreate', async (message) => {
  try {
    // Ignorer les messages du bot lui-même et des autres bots
    if (message.author.bot) return;

    // Traiter uniquement les messages privés (DM)
    if (message.channel.type !== ChannelType.DM) return;

    const tickets = loadTickets();
    const guild = await client.guilds.fetch(GUILD_ID).catch(() => null);

    if (!guild) {
      console.error('[messageCreate] Guild introuvable. Vérifiez GUILD_ID.');
      return;
    }

    // Assurer que le cache du guild est peuplé
    await guild.channels.fetch();

    if (tickets[message.author.id]) {
      // Ticket déjà ouvert → relayer le message dans le salon existant
      const success = await relayMessageToChannel(message, guild, tickets[message.author.id]);
      if (!success) {
        // Le salon a été supprimé manuellement, on nettoie et recrée un ticket
        delete tickets[message.author.id];
        saveTickets(tickets);
        await createTicket(message, guild, tickets);
      }
    } else {
      // Aucun ticket ouvert → en créer un nouveau
      await createTicket(message, guild, tickets);
    }
  } catch (err) {
    console.error('[messageCreate] Erreur non gérée :', err.message);
  }
});

// ── Commande /jouer ───────────────────────────────────────────
/**
 * Propose de choisir un jeu pour mettre à jour la bio.
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 */
async function handleJouerCommand(interaction) {
  if (currentPlayingUser) {
    return interaction.reply({ content: `Quelqu'un est déjà en train de jouer avec le jeu ${currentPlayingUser.gameName} (Utilisateur: ${currentPlayingUser.username}).`, flags: MessageFlags.Ephemeral });
  }

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`playgame-valorant-${interaction.user.id}`)
      .setLabel('Valorant')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`playgame-lol-${interaction.user.id}`)
      .setLabel('League of Legends')
      .setStyle(ButtonStyle.Primary)
  );

  await interaction.reply({ content: 'Choisis le jeu auquel tu vas jouer :', components: [row], flags: MessageFlags.Ephemeral });
}

// ── Commande /stop ────────────────────────────────────────────
/**
 * Réinitialise la bio du bot.
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 */
async function handleStopCommand(interaction) {
  if (currentPlayingUser && currentPlayingUser.userId !== interaction.user.id) {
    return interaction.reply({ content: `❌ Seul **${currentPlayingUser.username}** (qui est actuellement en jeu) peut utiliser cette commande pour arrêter son activité.`, flags: MessageFlags.Ephemeral });
  }

  if (currentPlayingUser && currentPlayingUser.timeoutId) {
    clearTimeout(currentPlayingUser.timeoutId);
  }
  currentPlayingUser = null;
  client.user.setActivity(null);
  await interaction.reply({ content: '✅ L\'activité a été réinitialisée.', flags: MessageFlags.Ephemeral });
}

// ── Commande /musique — rend muet un utilisateur 1 min ───────
/**
 * Applique un timeout de 60s à l'utilisateur et lui envoie un DM.
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 */
async function handleMusiqueCommand(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const targetUser = interaction.options.getUser('utilisateur');
  const guild = client.guilds.cache.get(GUILD_ID);

  let member;
  try {
    member = await guild.members.fetch(targetUser.id);
  } catch {
    return interaction.editReply({ content: `❌ Impossible de trouver **${targetUser.tag}** sur le serveur.` });
  }

  // Appliquer le mute vocal serveur (micro coupé dans tous les salons vocaux)
  try {
    await member.edit({ mute: true });
  } catch (err) {
    return interaction.editReply({ content: `❌ Impossible de rendre muet **${targetUser.tag}** (permissions insuffisantes ou utilisateur hors vocal ?).` });
  }

  await interaction.editReply({ content: `🔇 **${targetUser.tag}** est rendu muet sur le serveur pendant 1 minute.` });
  console.log(`[musique] ${targetUser.tag} mute vocal 60s par ${interaction.user.tag}`);

  // Lever le mute automatiquement après 60 secondes
  setTimeout(async () => {
    try {
      await member.edit({ mute: false });
      console.log(`[musique] ${targetUser.tag} unmute automatique après 60s`);
    } catch {
      // L'utilisateur a peut-être quitté le vocal entre-temps
    }
  }, 60 * 1000);
}

// ── Commande /son ─────────────────────────────────────────────
/**
 * Rend sourd (server deafen) un utilisateur pendant 60s dans les salons vocaux.
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 */
async function handleSonCommand(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const targetUser = interaction.options.getUser('utilisateur');
  const guild = client.guilds.cache.get(GUILD_ID);

  let member;
  try {
    member = await guild.members.fetch(targetUser.id);
  } catch {
    return interaction.editReply({ content: `❌ Impossible de trouver **${targetUser.tag}** sur le serveur.` });
  }

  // Appliquer le deafen vocal serveur (plus de son pendant 60s)
  try {
    await member.edit({ deaf: true });
  } catch (err) {
    return interaction.editReply({ content: `❌ Impossible de rendre sourd **${targetUser.tag}** (permissions insuffisantes ou utilisateur hors vocal ?).` });
  }

  await interaction.editReply({ content: `🔈 **${targetUser.tag}** est rendu sourd sur le serveur pendant 1 minute.` });
  console.log(`[son] ${targetUser.tag} deafen vocal 60s par ${interaction.user.tag}`);

  // Lever le deafen automatiquement après 60 secondes
  setTimeout(async () => {
    try {
      await member.edit({ deaf: false });
      console.log(`[son] ${targetUser.tag} undeafen automatique après 60s`);
    } catch {
      // L'utilisateur a peut-être quitté le vocal entre-temps
    }
  }, 60 * 1000);
}

// ── Commandes /rolereact-* ──────────────────────────────────────
/**
 * Crée (ou recrée) le panneau de rôles-réactions dans le salon courant.
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 */
async function handleRoleReactSetupCommand(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const config = loadRoleReactions();
  const embed = buildRoleReactEmbed(config);

  const message = await interaction.channel.send({ embeds: [embed] });

  // Réagir avec les emojis déjà configurés (au cas où le panneau est recréé)
  for (const emoji of Object.keys(config.roles)) {
    try {
      await message.react(emoji);
    } catch {
      // Emoji invalide — ignorer
    }
  }

  config.channelId = message.channel.id;
  config.messageId = message.id;
  saveRoleReactions(config);

  await interaction.editReply({ content: '✅ Panneau de rôles-réactions créé dans ce salon.' });
}

/**
 * Ajoute un jeu (emoji + rôle) au panneau existant.
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 */
async function handleRoleReactAddCommand(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const config = loadRoleReactions();
  if (!config.messageId) {
    return interaction.editReply({ content: '❌ Aucun panneau n\'existe encore. Utilise `/rolereact-setup` d\'abord.' });
  }

  const emoji = interaction.options.getString('emoji');
  const role = interaction.options.getRole('role');
  const label = interaction.options.getString('label');

  config.roles[emoji] = { roleId: role.id, label };
  saveRoleReactions(config);

  try {
    const channel = await client.channels.fetch(config.channelId);
    const message = await channel.messages.fetch(config.messageId);
    await message.edit({ embeds: [buildRoleReactEmbed(config)] });
    await message.react(emoji);
  } catch (err) {
    return interaction.editReply({ content: `❌ Impossible de mettre à jour le panneau : ${err.message}` });
  }

  await interaction.editReply({ content: `✅ **${label}** (${emoji}) ajouté — associé au rôle <@&${role.id}>.` });
}

/**
 * Retire un jeu du panneau existant.
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 */
async function handleRoleReactRemoveCommand(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const config = loadRoleReactions();
  const emoji = interaction.options.getString('emoji');

  if (!config.roles[emoji]) {
    return interaction.editReply({ content: `❌ Aucun jeu n'est associé à ${emoji}.` });
  }

  delete config.roles[emoji];
  saveRoleReactions(config);

  try {
    const channel = await client.channels.fetch(config.channelId);
    const message = await channel.messages.fetch(config.messageId);
    await message.edit({ embeds: [buildRoleReactEmbed(config)] });
    const reaction = message.reactions.cache.get(emoji);
    if (reaction) await reaction.remove();
  } catch (err) {
    return interaction.editReply({ content: `❌ Impossible de mettre à jour le panneau : ${err.message}` });
  }

  await interaction.editReply({ content: `✅ ${emoji} retiré du panneau.` });
}

// ── Commande /avatar ───────────────────────────────────────────
/**
 * Affiche la photo de profil de l'utilisateur ciblé.
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 */
async function handleAvatarCommand(interaction) {
  const targetUser = interaction.options.getUser('utilisateur');
  const avatarUrl = targetUser.displayAvatarURL({ size: 1024, extension: 'png', forceStatic: false });

  const { EmbedBuilder } = require('discord.js');
  const embed = new EmbedBuilder()
    .setTitle(`Avatar de ${targetUser.username}`)
    .setImage(avatarUrl)
    .setColor(0x5865f2);

  await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
}

// ── Commande /clear — Vide le salon (clone + suppression) ────
/**
 * Demande confirmation avant de vider le salon courant.
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 */
async function handleClearCommand(interaction) {
  const oldChannel = interaction.channel;
  if (!oldChannel || oldChannel.type !== ChannelType.GuildText) {
    return interaction.reply({ content: '❌ Cette commande ne fonctionne que dans un salon textuel.', flags: MessageFlags.Ephemeral });
  }

  const confirmRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`clear-confirm-${interaction.user.id}`)
      .setLabel('Confirmer')
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId(`clear-cancel-${interaction.user.id}`)
      .setLabel('Annuler')
      .setStyle(ButtonStyle.Secondary)
  );

  await interaction.reply({
    content: `⚠️ Es-tu sûr de vouloir vider **#${oldChannel.name}** ? Tous les messages seront définitivement perdus.`,
    components: [confirmRow],
    flags: MessageFlags.Ephemeral,
  });
}

/**
 * Vide entièrement un salon en le clonant (mêmes paramètres,
 * permissions et position) puis en supprimant l'original. Le nouveau
 * salon ne contient donc plus aucun message.
 * @param {import('discord.js').ButtonInteraction} interaction
 */
async function executeClear(interaction) {
  await interaction.update({ content: '⏳ Vidage du salon en cours...', components: [] });

  const oldChannel = interaction.channel;

  try {
    const newChannel = await oldChannel.clone({
      reason: `Salon vidé par ${interaction.user.tag} via /clear`,
    });
    await newChannel.setPosition(oldChannel.position);
    await oldChannel.delete(`Salon vidé par ${interaction.user.tag} via /clear`);

    await newChannel.send({ content: `🧹 Salon vidé par **${interaction.user.tag}**.` });
    console.log(`[clear] Salon #${oldChannel.name} vidé par ${interaction.user.tag}`);
  } catch (err) {
    console.error('[clear] Erreur lors du vidage du salon :', err.message);
  }
}

// ── Commande /rappel — Ping l'auteur après un délai ──────────
/**
 * Planifie un rappel : après le délai indiqué, ping l'auteur de la
 * commande dans le même salon avec la raison fournie.
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 */
async function handleRappelCommand(interaction) {
  const minutes = interaction.options.getInteger('temps');
  const raison = interaction.options.getString('raison');
  const channel = interaction.channel;

  await interaction.reply({
    content: `⏰ Rappel programmé dans **${minutes} minute${minutes > 1 ? 's' : ''}** : "${raison}"`,
    flags: MessageFlags.Ephemeral,
  });

  setTimeout(async () => {
    try {
      await channel.send({ content: `⏰ <@${interaction.user.id}> Rappel : ${raison}` });
    } catch (err) {
      console.error('[rappel] Erreur lors de l\'envoi du rappel :', err.message);
    }
  }, minutes * 60 * 1000);
}

// ── Commande /warn ────────────────────────────────────────────
/**
 * Avertit un utilisateur par DM.
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 */
async function handleWarnCommand(interaction) {
  const targetUser = interaction.options.getUser('utilisateur');
  const reason = interaction.options.getString('raison');

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  try {
    const embed = new EmbedBuilder()
      .setColor('#FFA500')
      .setTitle('⚠️ Avertissement')
      .setDescription(`Vous avez reçu un avertissement sur le serveur **${interaction.guild.name}**.`)
      .addFields({ name: 'Raison', value: reason })
      .setTimestamp();

    await targetUser.send({ embeds: [embed] });
    await interaction.editReply({ content: `✅ L'utilisateur ${targetUser.tag} a été averti en DM pour : **${reason}**` });
  } catch (error) {
    console.error('[warn] Erreur lors de l\'envoi du DM :', error);
    await interaction.editReply({ content: `❌ Impossible d'envoyer un DM à ${targetUser.tag}. Il a peut-être bloqué les messages privés.` });
  }
}

// ── Commande /kick ────────────────────────────────────────────
/**
 * Expulse un utilisateur du serveur.
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 */
async function handleKickCommand(interaction) {
  const targetUser = interaction.options.getUser('utilisateur');
  const reason = interaction.options.getString('raison') || 'Aucune raison spécifiée';
  
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  try {
    const member = await interaction.guild.members.fetch(targetUser.id);
    
    if (!member.kickable) {
      return interaction.editReply({ content: `❌ Je n'ai pas les permissions nécessaires pour expulser **${targetUser.tag}**. Son rôle est peut-être supérieur au mien.` });
    }

    // Tenter d'envoyer un DM avant de kick
    try {
      const dmEmbed = new EmbedBuilder()
        .setColor('#FFA500')
        .setTitle('👢 Expulsion')
        .setDescription(`Vous avez été expulsé du serveur **${interaction.guild.name}**.`)
        .addFields({ name: 'Raison', value: reason })
        .setTimestamp();
      await targetUser.send({ embeds: [dmEmbed] });
    } catch (e) {
      console.warn(`Impossible d'envoyer un DM de kick à ${targetUser.tag}`);
    }

    await member.kick(`Expulsé par ${interaction.user.tag} - Raison: ${reason}`);
    
    await interaction.editReply({ content: `✅ **${targetUser.tag}** a été expulsé avec succès.\nRaison: ${reason}` });
  } catch (error) {
    console.error('[kick] Erreur:', error);
    await interaction.editReply({ content: `❌ Erreur lors de l'expulsion de ${targetUser.tag}. Il n'est peut-être pas sur le serveur.` });
  }
}

// ── Commande /ban ─────────────────────────────────────────────
/**
 * Bannit un utilisateur du serveur.
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 */
async function handleBanCommand(interaction) {
  const targetUser = interaction.options.getUser('utilisateur');
  const reason = interaction.options.getString('raison') || 'Aucune raison spécifiée';
  
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  try {
    // Tenter d'envoyer un DM avant de ban (si l'utilisateur est sur le serveur)
    try {
      const member = await interaction.guild.members.fetch(targetUser.id);
      if (!member.bannable) {
        return interaction.editReply({ content: `❌ Je n'ai pas les permissions nécessaires pour bannir **${targetUser.tag}**. Son rôle est peut-être supérieur au mien.` });
      }
      
      const dmEmbed = new EmbedBuilder()
        .setColor('#FF0000')
        .setTitle('🔨 Bannissement')
        .setDescription(`Vous avez été banni du serveur **${interaction.guild.name}**.`)
        .addFields({ name: 'Raison', value: reason })
        .setTimestamp();
      await targetUser.send({ embeds: [dmEmbed] });
    } catch (e) {
      console.warn(`Impossible d'envoyer un DM de ban à ${targetUser.tag} (ou non présent)`);
    }

    await interaction.guild.members.ban(targetUser.id, { reason: `Banni par ${interaction.user.tag} - Raison: ${reason}` });
    
    await interaction.editReply({ content: `✅ **${targetUser.tag}** a été banni avec succès.\nRaison: ${reason}` });
  } catch (error) {
    console.error('[ban] Erreur:', error);
    await interaction.editReply({ content: `❌ Erreur lors du bannissement de ${targetUser.tag}.` });
  }
}

// ── Commande /unban ───────────────────────────────────────────
/**
 * Débannit un utilisateur via son ID.
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 */
async function handleUnbanCommand(interaction) {
  const userId = interaction.options.getString('id');
  const reason = interaction.options.getString('raison') || 'Aucune raison spécifiée';
  
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  try {
    await interaction.guild.members.unban(userId, `Débanni par ${interaction.user.tag} - Raison: ${reason}`);
    await interaction.editReply({ content: `✅ L'utilisateur avec l'ID **${userId}** a été débanni avec succès.\nRaison: ${reason}` });
  } catch (error) {
    console.error('[unban] Erreur:', error);
    await interaction.editReply({ content: `❌ Erreur lors du débannissement. Vérifiez que l'ID **${userId}** est valide et que cet utilisateur est bien banni.` });
  }
}

// ── Commande /timeout ─────────────────────────────────────────
/**
 * Exclut temporairement un utilisateur (timeout).
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 */
async function handleTimeoutCommand(interaction) {
  const targetUser = interaction.options.getUser('utilisateur');
  const duration = interaction.options.getInteger('duree');
  const reason = interaction.options.getString('raison') || 'Aucune raison spécifiée';
  
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  try {
    const member = await interaction.guild.members.fetch(targetUser.id);
    
    if (!member.moderatable) {
      return interaction.editReply({ content: `❌ Je n'ai pas les permissions nécessaires pour timeout **${targetUser.tag}**.` });
    }

    // Le temps doit être en millisecondes (jusqu'à 28 jours)
    const msDuration = duration * 60 * 1000;
    
    await member.timeout(msDuration, `Timeout par ${interaction.user.tag} - Raison: ${reason}`);
    
    // Tenter d'envoyer un DM
    try {
      const dmEmbed = new EmbedBuilder()
        .setColor('#FFA500')
        .setTitle('⏱️ Timeout')
        .setDescription(`Vous avez été mis en timeout sur le serveur **${interaction.guild.name}** pour **${duration} minutes**.`)
        .addFields({ name: 'Raison', value: reason })
        .setTimestamp();
      await targetUser.send({ embeds: [dmEmbed] });
    } catch (e) {
      console.warn(`Impossible d'envoyer un DM de timeout à ${targetUser.tag}`);
    }

    await interaction.editReply({ content: `✅ **${targetUser.tag}** a été mis en timeout pour ${duration} minute(s).\nRaison: ${reason}` });
  } catch (error) {
    console.error('[timeout] Erreur:', error);
    await interaction.editReply({ content: `❌ Erreur lors de l'application du timeout sur ${targetUser.tag}.` });
  }
}

// ── Commande /untimeout ───────────────────────────────────────
/**
 * Retire le timeout d'un utilisateur.
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 */
async function handleUntimeoutCommand(interaction) {
  const targetUser = interaction.options.getUser('utilisateur');
  
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  try {
    const member = await interaction.guild.members.fetch(targetUser.id);
    
    if (!member.moderatable) {
      return interaction.editReply({ content: `❌ Je n'ai pas les permissions nécessaires pour gérer **${targetUser.tag}**.` });
    }

    if (!member.isCommunicationDisabled()) {
      return interaction.editReply({ content: `ℹ️ **${targetUser.tag}** n'est pas actuellement en timeout.` });
    }

    await member.timeout(null, `Timeout retiré par ${interaction.user.tag}`);
    
    // Tenter d'envoyer un DM
    try {
      const dmEmbed = new EmbedBuilder()
        .setColor('#00FF00')
        .setTitle('✅ Fin de Timeout')
        .setDescription(`Votre timeout sur le serveur **${interaction.guild.name}** a été retiré.`)
        .setTimestamp();
      await targetUser.send({ embeds: [dmEmbed] });
    } catch (e) {
      // Ignorer si les DMs sont fermés
    }

    await interaction.editReply({ content: `✅ Le timeout de **${targetUser.tag}** a été retiré avec succès.` });
  } catch (error) {
    console.error('[untimeout] Erreur:', error);
    await interaction.editReply({ content: `❌ Erreur lors du retrait du timeout pour ${targetUser.tag}.` });
  }
}

// ── Commande /IPL ─────────────────────────────────────────────
/**
 * Répond avec une explication sur les IPL dans GTA V / RAGE MP.
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 */
async function handleIplCommand(interaction) {
  await interaction.reply({
    content: `Un IPL (Interior Placement Loader) est un fichier interne à GTA V qui dit au jeu "charge cet intérieur en mémoire".

Par défaut, GTA V ne charge pas tous les intérieurs en même temps pour économiser les ressources. Les appartements, bunkers, bureaux, etc. sont invisibles et inaccessibles jusqu'à ce que le jeu reçoive l'instruction de les charger.

En appelant un IPL dans ton code RAGE MP, tu "actives" l'intérieur : il apparaît dans le monde et les joueurs peuvent y entrer. Sans ça, le lieu n'existe tout simplement pas dans la session.
https://wiki.rage.mp/wiki/Interiors_and_Locations`,
  });
}

// ── Commande /open — ouvrir un ticket vers un utilisateur ────
/**
 * Crée un ticket initié par le staff et DM l'utilisateur ciblé.
 *
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {Object} tickets
 */
async function handleOpenCommand(interaction, tickets) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const targetUser = interaction.options.getUser('utilisateur');
  const messageText = interaction.options.getString('message');
  const guild = client.guilds.cache.get(GUILD_ID);

  // Vérifier qu'un ticket n'est pas déjà ouvert pour cet utilisateur
  if (tickets[targetUser.id]) {
    const existingChannel = guild.channels.cache.get(tickets[targetUser.id]);
    return interaction.editReply({
      content: `⚠️ Un ticket est déjà ouvert pour **${targetUser.tag}** : <#${existingChannel?.id ?? tickets[targetUser.id]}>.`,
    });
  }

  // Récupérer le label du modérateur (rôle + pseudo)
  let moderatorLabel = `**${interaction.user.username}**`;
  try {
    const member = await guild.members.fetch(interaction.user.id);
    const displayName = member.displayName;
    const topRole = member.roles.cache
      .filter((r) => r.name !== '@everyone')
      .sort((a, b) => b.position - a.position)
      .first();
    moderatorLabel = topRole
      ? `**(${topRole.name}) ${displayName}**`
      : `**${displayName}**`;
  } catch { /* conserve le fallback */ }

  // Créer la catégorie / le salon de ticket
  let category;
  if (TICKET_CATEGORY_ID) category = guild.channels.cache.get(TICKET_CATEGORY_ID);
  if (!category) {
    category = guild.channels.cache.find(
      (c) => c.type === ChannelType.GuildCategory && c.name === '▬▬▬🎫 Tickets ▬▬▬'
    );
  }
  if (!category) {
    category = await guild.channels.create({
      name: '▬▬▬🎫 Tickets ▬▬▬',
      type: ChannelType.GuildCategory,
      permissionOverwrites: [
        { id: guild.roles.everyone, deny: [PermissionFlagsBits.ViewChannel] },
        { id: STAFF_ROLE_ID, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] },
        { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] },
      ],
    });
  }

  const channelName = `ticket-${cleanUsername(targetUser.username)}`;
  const ticketChannel = await guild.channels.create({
    name: channelName,
    type: ChannelType.GuildText,
    parent: category.id,
    permissionOverwrites: [
      { id: guild.roles.everyone, deny: [PermissionFlagsBits.ViewChannel] },
      { id: STAFF_ROLE_ID, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] },
      { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] },
    ],
  });

  // Récapitulatif dans le salon du ticket
  const recapEmbed = new EmbedBuilder()
    .setColor(0x8B0000)
    .setTitle('📤 Ticket ouvert par le Staff')
    .addFields(
      { name: 'Utilisateur', value: `<@${targetUser.id}> (${targetUser.tag})` },
      { name: 'Message', value: messageText }
    )
    .setTimestamp();

  await ticketChannel.send({
    content: `${NOTIFY_USER_ID ? `<@${NOTIFY_USER_ID}>` : `<@&${STAFF_ROLE_ID}>`} — Ticket ouvert vers <@${targetUser.id}>`,
    embeds: [recapEmbed],
  });

  // Stocker l'association
  tickets[targetUser.id] = ticketChannel.id;
  saveTickets(tickets);

  // DM à l'utilisateur ciblé — message du staff + embed de confirmation
  try {
    const confirmEmbed = buildSupportEmbed(
      'Salut !\nUn membre du Staff t\'a contacté. Voici son message ci-dessous.',
      client.user.displayAvatarURL()
    );
    await targetUser.send({ embeds: [confirmEmbed] });
    await targetUser.send({ content: `${moderatorLabel} : ${messageText}` });
  } catch {
    await ticketChannel.send({ content: `⚠️ Impossible d'envoyer le DM à **${targetUser.tag}** (DMs fermés ou bot bloqué).` });
  }

  await interaction.editReply({ content: `✅ Ticket créé dans <#${ticketChannel.id}> et DM envoyé à **${targetUser.tag}**.` });
  console.log(`[openTicket] Ticket ouvert par ${interaction.user.tag} vers ${targetUser.tag}`);
}

// ── Commande /personnalisation — nom / avatar / bannière du bot ─
/**
 * Affiche 3 boutons (Nom / Avatar / Bannière). Le clic sur un bouton
 * ouvre une fenêtre de 30 secondes pour envoyer la valeur souhaitée.
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 */
async function handlePersonnalisationCommand(interaction) {
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`perso-nom-${interaction.user.id}`)
      .setLabel('Nom')
      .setEmoji('📛')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`perso-avatar-${interaction.user.id}`)
      .setLabel('Avatar')
      .setEmoji('🖼️')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`perso-banniere-${interaction.user.id}`)
      .setLabel('Bannière')
      .setEmoji('🎨')
      .setStyle(ButtonStyle.Primary)
  );

  await interaction.reply({
    content: 'Que veux-tu modifier ?',
    components: [row],
    flags: MessageFlags.Ephemeral,
  });
}

/**
 * Télécharge un fichier depuis une URL (CDN Discord) et retourne un Buffer.
 * @param {string} url
 * @returns {Promise<Buffer>}
 */
async function downloadImageBuffer(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Téléchargement de l'image échoué (HTTP ${response.status})`);
  }
  const arrayBuffer = await response.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

/**
 * Gère le clic sur l'un des 3 boutons de /personnalisation : attend
 * 30 secondes une réponse de l'admin dans le salon (texte pour le nom,
 * pièce jointe PNG/GIF pour l'avatar/la bannière) puis applique le
 * changement automatiquement.
 * @param {import('discord.js').ButtonInteraction} interaction
 * @param {'nom' | 'avatar' | 'banniere'} type
 */
async function handlePersonnalisationChoice(interaction, type) {
  const promptText = type === 'nom'
    ? '✏️ Envoie le **nouveau nom** du bot dans ce salon (tu as 30 secondes).'
    : '🖼️ Envoie l\'image (**PNG** ou **GIF**) souhaitée dans ce salon (tu as 30 secondes).';

  await interaction.update({ content: promptText, components: [] });

  const collected = await interaction.channel.awaitMessages({
    filter: (m) => m.author.id === interaction.user.id,
    max: 1,
    time: 30_000,
  });

  const msg = collected.first();
  if (!msg) {
    return interaction.followUp({ content: '⏳ Temps écoulé, aucune modification appliquée.', flags: MessageFlags.Ephemeral });
  }

  msg.delete().catch(() => {}); // Nettoie le salon (échoue silencieusement si permission manquante)

  try {
    if (type === 'nom') {
      const newName = msg.content.trim();
      if (!newName) throw new Error('Le nom envoyé est vide.');

      await client.user.setUsername(newName);
      await interaction.followUp({ content: `✅ Nom du bot changé en **${newName}**.` });
      console.log(`[personnalisation] Nom changé en "${newName}" par ${interaction.user.tag}`);
    } else {
      const attachment = msg.attachments.first();
      const validExt  = attachment && /\.(png|gif)$/i.test(attachment.name || '');
      const validType = attachment && ['image/png', 'image/gif'].includes(attachment.contentType);

      if (!attachment || (!validExt && !validType)) {
        throw new Error('Aucune image PNG ou GIF valide n\'a été reçue.');
      }

      const buffer = await downloadImageBuffer(attachment.url);

      if (type === 'avatar') {
        await client.user.setAvatar(buffer);
        await interaction.followUp({ content: '✅ Avatar du bot mis à jour.' });
        console.log(`[personnalisation] Avatar changé par ${interaction.user.tag}`);
      } else {
        await client.user.setBanner(buffer);
        await interaction.followUp({ content: '✅ Bannière du bot mise à jour.' });
        console.log(`[personnalisation] Bannière changée par ${interaction.user.tag}`);
      }
    }
  } catch (err) {
    console.error('[personnalisation] Erreur :', err.message);

    let errorMessage = `❌ Échec de la modification : ${err.message}`;
    if (err.message.includes('USERNAME_TOO_MANY_REQUESTS')) {
      errorMessage = '❌ Discord limite les changements de nom à quelques fois par heure. Réessaie plus tard.';
    } else if (err.code === 50035) {
      errorMessage = '❌ Discord a refusé le fichier (format invalide, ou changement trop fréquent).';
    }

    await interaction.followUp({ content: errorMessage, flags: MessageFlags.Ephemeral });
  }
}

// ── Commande /embed — Créer un message embed ─────────────────
/**
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 */
async function handleEmbedCommand(interaction) {
  const titre = interaction.options.getString('titre');
  const description = interaction.options.getString('description').replace(/\\n/g, '\n');
  const couleurOption = interaction.options.getString('couleur');
  const salon = interaction.options.getChannel('salon') || interaction.channel;

  let couleur = 0x5865f2; // Blurple par défaut
  if (couleurOption) {
    if (couleurOption.startsWith('#')) {
      couleur = parseInt(couleurOption.replace('#', ''), 16);
    } else {
      const colors = {
        'rouge': 0xFF0000,
        'vert': 0x00FF00,
        'bleu': 0x0000FF,
        'jaune': 0xFFFF00,
        'orange': 0xFFA500,
        'violet': 0x800080,
        'noir': 0x000000,
        'blanc': 0xFFFFFF
      };
      if (colors[couleurOption.toLowerCase()]) {
        couleur = colors[couleurOption.toLowerCase()];
      }
    }
  }

  const embed = new EmbedBuilder()
    .setTitle(titre)
    .setDescription(description)
    .setColor(couleur);

  try {
    await salon.send({ embeds: [embed] });
    await interaction.reply({ content: `✅ Embed envoyé avec succès dans <#${salon.id}> !`, flags: MessageFlags.Ephemeral });
  } catch (err) {
    await interaction.reply({ content: `❌ Impossible d'envoyer l'embed dans ce salon : ${err.message}`, flags: MessageFlags.Ephemeral });
  }
}

// ── Commande /envoyer — Envoyer un message dans un salon ─────────────────
/**
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 */
async function handleEnvoyerCommand(interaction) {
  const salon = interaction.options.getChannel('salon');
  const message = interaction.options.getString('message').replace(/\\n/g, '\n');

  try {
    await salon.send({ content: message });
    await interaction.reply({ content: `✅ Message envoyé avec succès dans <#${salon.id}> !`, flags: MessageFlags.Ephemeral });
  } catch (err) {
    await interaction.reply({ content: `❌ Impossible d'envoyer le message dans ce salon : ${err.message}`, flags: MessageFlags.Ephemeral });
  }
}

// ── Commande /info — Affiche les informations d'un utilisateur ──
/**
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 */
async function handleInfoCommand(interaction) {
  const targetUser = interaction.options.getUser('utilisateur');

  if (!targetUser) {
    return interaction.reply({ content: '❌ Utilisateur introuvable.', flags: MessageFlags.Ephemeral });
  }

  await interaction.deferReply();

  let targetMember = null;
  if (interaction.guild) {
    try {
      targetMember = await interaction.guild.members.fetch(targetUser.id);
    } catch (err) {
      // Ignorer si l'utilisateur n'est pas sur le serveur
    }
  }

  const embed = new EmbedBuilder()
    .setTitle(`Informations de ${targetUser.username}`)
    .setThumbnail(targetUser.displayAvatarURL({ dynamic: true, size: 512 }))
    .setColor(0x5865f2)
    .addFields(
      { name: '👤 Nom', value: targetUser.username, inline: true },
      { name: '🆔 ID', value: targetUser.id, inline: true },
      { name: '📅 Compte créé le', value: `<t:${Math.floor(targetUser.createdTimestamp / 1000)}:D> (<t:${Math.floor(targetUser.createdTimestamp / 1000)}:R>)`, inline: false }
    );

  if (targetMember) {
    const roles = targetMember.roles.cache
      .filter(r => r.id !== interaction.guild.id)
      .map(r => r.toString())
      .join(', ');

    embed.addFields(
      { name: '📥 A rejoint le serveur le', value: `<t:${Math.floor(targetMember.joinedTimestamp / 1000)}:D> (<t:${Math.floor(targetMember.joinedTimestamp / 1000)}:R>)`, inline: false },
      { name: '🎭 Rôles', value: roles || 'Aucun', inline: false }
    );
  }

  await interaction.editReply({ embeds: [embed] });
}

// ── Commande /infoaziz — Afficher toutes les fonctionnalités d'Aziz ──
/**
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 */
async function handleInfoAzizCommand(interaction) {
  await interaction.deferReply();

  let description = "**Voici toutes mes fonctionnalités (Commandes Serveur) :**\n\n";

  try {
    const commands = await interaction.guild.commands.fetch();
    
    commands.forEach(cmd => {
      const adminCmds = ['musique', 'son', 'rolereact-setup', 'rolereact-add', 'rolereact-remove', 'open', 'clear', 'warn', 'personnalisation', 'embed', 'envoyer'];
      const modCmds = ['kick', 'ban', 'unban', 'timeout', 'untimeout'];
      const isAdminOrMod = adminCmds.includes(cmd.name) || modCmds.includes(cmd.name);
      description += `**/${cmd.name}** ${isAdminOrMod ? '*(Admin/Mod)*' : ''} : ${cmd.description}\n`;
    });
  } catch (error) {
    console.error("Erreur lors de la récupération des commandes :", error);
    description += "*(Impossible de charger la liste des commandes dynamiquement)*\n";
  }

  description += "\n**Fonctionnalités en Message Privé (DM) :**\n";
  description += "**Tickets de Support** : Envoie-moi n'importe quel autre message pour ouvrir un ticket avec le staff.\n";

  const embed = new EmbedBuilder()
    .setTitle("ℹ️ Informations & Fonctionnalités d'Aziz")
    .setColor(0x5865f2)
    .setDescription(description)
    .setThumbnail(interaction.client.user.displayAvatarURL());

  await interaction.editReply({ embeds: [embed] });
}

// ── Commande /gif — Convertit une image ou vidéo en GIF ────
/**
 * Convertit le fichier fourni en fichier GIF.
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 */
async function handleGifCommand(interaction) {
  const attachment = interaction.options.getAttachment('fichier');

  if (!attachment) {
    return interaction.reply({ content: '❌ Merci d\'envoyer un fichier (image ou vidéo).', flags: MessageFlags.Ephemeral });
  }

  const isImage = attachment.contentType && attachment.contentType.startsWith('image/');
  const isVideo = attachment.contentType && attachment.contentType.startsWith('video/');

  if (!isImage && !isVideo) {
    return interaction.reply({ content: '❌ Le fichier doit être une image ou une vidéo.', flags: MessageFlags.Ephemeral });
  }

  await interaction.deferReply();

  try {
    const inputBuffer = await downloadImageBuffer(attachment.url);
    let gifBuffer;

    if (isImage) {
      // Pour les images, on utilise sharp
      gifBuffer = await sharp(inputBuffer).gif().toBuffer();
    } else if (isVideo) {
      // Pour les vidéos, on utilise fluent-ffmpeg
      const tempInput = path.join(__dirname, `temp_in_${Date.now()}_${attachment.name}`);
      const tempOutput = path.join(__dirname, `temp_out_${Date.now()}.gif`);
      
      fs.writeFileSync(tempInput, inputBuffer);
      
      await new Promise((resolve, reject) => {
        ffmpeg(tempInput)
          .outputOptions([
            '-vf', 'fps=10,scale=320:-1:flags=lanczos',
            '-loop', '0'
          ])
          .toFormat('gif')
          .on('end', resolve)
          .on('error', reject)
          .save(tempOutput);
      });
      
      gifBuffer = fs.readFileSync(tempOutput);
      
      // Cleanup temp files
      fs.unlinkSync(tempInput);
      fs.unlinkSync(tempOutput);
    }

    const outputName = attachment.name.replace(/\.[^/.]+$/, "") + '.gif';
    const file = new AttachmentBuilder(gifBuffer, { name: outputName });

    await interaction.editReply({ content: '✅ Conversion terminée !', files: [file] });
    console.log(`[gif] Conversion effectuée par ${interaction.user.tag}`);
  } catch (err) {
    console.error('[gif] Erreur :', err.message);
    await interaction.editReply({ content: `❌ Échec de la conversion : ${err.message}` });
  }
}

// ── Commande /svg — Convertit une image en fichier SVG ────
/**
 * Convertit l'image fournie en fichier SVG.
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 */
async function handleSvgCommand(interaction) {
  const attachment = interaction.options.getAttachment('fichier');

  if (!attachment) {
    return interaction.reply({ content: '❌ Merci d\'envoyer une image.', flags: MessageFlags.Ephemeral });
  }

  const isImage = attachment.contentType && attachment.contentType.startsWith('image/');

  if (!isImage) {
    return interaction.reply({ content: '❌ Le fichier doit être une image.', flags: MessageFlags.Ephemeral });
  }

  await interaction.deferReply();

  try {
    const inputBuffer = await downloadImageBuffer(attachment.url);
    
    // Convertir l'image en PNG avec sharp (potrace préfère ça ou les bitmaps purs)
    const pngBuffer = await sharp(inputBuffer).png().toBuffer();

    const svgString = await new Promise((resolve, reject) => {
      potrace.trace(pngBuffer, (err, svg) => {
        if (err) reject(err);
        else resolve(svg);
      });
    });

    const svgBuffer = Buffer.from(svgString);
    const outputName = attachment.name.replace(/\.[^/.]+$/, "") + '.svg';
    const file = new AttachmentBuilder(svgBuffer, { name: outputName });

    await interaction.editReply({ content: '✅ Conversion terminée !', files: [file] });
    console.log(`[svg] Conversion effectuée par ${interaction.user.tag}`);
  } catch (err) {
    console.error('[svg] Erreur :', err.message);
    await interaction.editReply({ content: `❌ Échec de la conversion : ${err.message}` });
  }
}

// ── Annonce automatique des nouveautés (CHANGELOG.md) ────────
/**
 * Parse le fichier CHANGELOG.md et retourne la liste des entrées
 * sous la forme [{ version, date, items: string[] }], triées de
 * la plus récente à la plus ancienne (ordre du fichier).
 */
function parseChangelog() {
  const CHANGELOG_FILE = path.join(__dirname, 'CHANGELOG.md');
  let content;
  try {
    content = fs.readFileSync(CHANGELOG_FILE, 'utf-8');
  } catch {
    return [];
  }

  const entries = [];
  const blocks = content.split(/^## /m).slice(1);

  for (const block of blocks) {
    const [headerLine, ...rest] = block.split('\n');
    const match = headerLine.match(/^([^\s]+)\s*-\s*(.*?)(?:\s+par\s+(.+))?$/i);
    if (!match) continue;

    const [, version, date, author] = match;
    const items = rest
      .filter((line) => line.trim().startsWith('-'))
      .map((line) => line.trim().replace(/^-\s*/, ''));

    entries.push({ version: version.trim(), date: date.trim(), author: author ? author.trim() : null, items });
  }

  return entries;
}

/**
 * Compare la dernière version du CHANGELOG à la dernière version
 * annoncée (stockée dans logConfig.json). Si une nouvelle version
 * est détectée, publie automatiquement l'annonce dans #logs.
 */
async function checkAndAnnounceNouveaute() {
  const entries = parseChangelog();
  if (entries.length === 0) return;

  const latest = entries[0];
  const logConfig = loadLogConfig();

  if (logConfig.lastAnnouncedVersion === latest.version) return;
  if (!logConfig.logChannelId) return;

  try {
    const logChannel = await client.channels.fetch(logConfig.logChannelId);
    const embed = new EmbedBuilder()
      .setTitle(`🚀 Nouveauté — v${latest.version}`)
      .setDescription(latest.items.length > 0 ? latest.items.map((i) => `• ${i}`).join('\n') : 'Mise à jour du bot.')
      .setColor(0x5865f2)
      .setTimestamp();

    if (latest.author) {
      embed.setFooter({ text: `Publié le ${latest.date} par ${latest.author}` });
    } else {
      embed.setFooter({ text: `Publié le ${latest.date}` });
    }

    await logChannel.send({ embeds: [embed] });
    console.log(`[nouveaute] Annonce automatique publiée pour la version ${latest.version}`);

    saveLogConfig({ ...logConfig, lastAnnouncedVersion: latest.version });
  } catch (err) {
    console.error('[nouveaute] Erreur lors de l\'annonce automatique :', err.message);
  }
}

// Réception des interactions (commandes slash)
client.on('interactionCreate', async (interaction) => {
  try {
    if (interaction.isButton()) {
      const [action, type, userId] = interaction.customId.split('-');

      if (interaction.user.id !== userId) {
        return interaction.reply({ content: '❌ Seule la personne ayant lancé la commande peut interagir.', flags: MessageFlags.Ephemeral });
      }

      if (action === 'clear') {
        if (type === 'confirm') {
          await executeClear(interaction);
        } else if (type === 'cancel') {
          await interaction.update({ content: '❌ Vidage annulé.', components: [] });
        }
        return;
      }

      if (action === 'perso') {
        await handlePersonnalisationChoice(interaction, type);
        return;
      }


      if (action === 'playgame') {
        if (currentPlayingUser && currentPlayingUser.userId !== interaction.user.id) {
          try {
            const playingUserObj = await client.users.fetch(currentPlayingUser.userId);
            await playingUserObj.send(`${interaction.user.username} a demandé à jouer, je l'ai envoyée se faire voir...`);
          } catch (err) {
            console.error("Erreur lors de l'envoi du DM au joueur en cours", err);
          }
          return interaction.reply({ content: `Tu sais pas lire ? ${currentPlayingUser.username} est déjà en train de jouer, tire toi !`, flags: MessageFlags.Ephemeral });
        }

        const gameName = type === 'valorant' ? 'Valorant' : 'League of Legends';
        
        if (currentPlayingUser && currentPlayingUser.timeoutId) {
          clearTimeout(currentPlayingUser.timeoutId);
        }

        currentPlayingUser = {
          userId: interaction.user.id,
          username: interaction.user.username,
          gameName: gameName,
          timeoutId: null
        };
        
        client.user.setActivity({
          name: gameName,
          type: 0,
          state: `Joué par ${interaction.user.username}`
        });

        await interaction.update({ content: `✅ Ton jeu a été défini sur **${gameName}**. Je te recontacterai dans 1 heure !`, components: [] });

        const checkUserId = userId;
        currentPlayingUser.timeoutId = setTimeout(async () => {
          try {
            const user = await client.users.fetch(checkUserId);
            if (!user) return;
            const dmChannel = await user.createDM();
            
            const row = new ActionRowBuilder().addComponents(
              new ButtonBuilder()
                .setCustomId(`stillplaying-yes-${checkUserId}`)
                .setLabel('Toujours en jeu')
                .setStyle(ButtonStyle.Success),
              new ButtonBuilder()
                .setCustomId(`stillplaying-no-${checkUserId}`)
                .setLabel("J'ai fini")
                .setStyle(ButtonStyle.Danger)
            );
            
            const checkMsg = await dmChannel.send({ content: `<@${checkUserId}>, es-tu toujours en jeu ? (Sans réponse d'ici 2 minutes, je réinitialise la bio)`, components: [row] });
            
            const filter = i => i.customId.startsWith('stillplaying-') && i.user.id === checkUserId;
            try {
              const collected = await checkMsg.awaitMessageComponent({ filter, time: 120000 });
              if (collected.customId.includes('-yes-')) {
                await collected.update({ content: "✅ D'accord, bon jeu !", components: [] });
              } else {
                await collected.update({ content: '✅ Bio réinitialisée. Merci !', components: [] });
                currentPlayingUser = null;
                client.user.setActivity(null);
              }
            } catch (err) {
              currentPlayingUser = null;
              client.user.setActivity(null);
              await checkMsg.edit({ content: `Le temps est écoulé, la bio a été réinitialisée.`, components: [] }).catch(() => {});
            }
          } catch(e) {
            console.error('[playgame timeout error]', e);
          }
        }, 3600 * 1000);

        return;
      }

      return;
    }

    if (!interaction.isChatInputCommand()) return;

    // === VÉRIFICATION DES PERMISSIONS POUR LE RÔLE DÉDIÉ ===
    const adminRoleID = '1523716970376200223';
    const hasAdminRole = interaction.member && interaction.member.roles && interaction.member.roles.cache.has(adminRoleID);
    const hasAdminPerm = interaction.member && interaction.member.permissions && interaction.member.permissions.has(PermissionFlagsBits.Administrator);

    const adminCommands = ['musique', 'son', 'rolereact-setup', 'rolereact-add', 'rolereact-remove', 'open', 'clear', 'warn', 'personnalisation', 'embed', 'envoyer'];
    if (adminCommands.includes(interaction.commandName)) {
      if (!hasAdminPerm && !hasAdminRole) {
        return interaction.reply({ content: '❌ Tu n\'as pas la permission d\'utiliser cette commande (Administrateur ou rôle requis).', flags: MessageFlags.Ephemeral });
      }
    }

    const modCommands = ['kick', 'ban', 'unban', 'timeout', 'untimeout'];
    if (modCommands.includes(interaction.commandName)) {
      let hasModPerm = false;
      if (['kick'].includes(interaction.commandName)) hasModPerm = interaction.member && interaction.member.permissions && interaction.member.permissions.has(PermissionFlagsBits.KickMembers);
      if (['ban', 'unban'].includes(interaction.commandName)) hasModPerm = interaction.member && interaction.member.permissions && interaction.member.permissions.has(PermissionFlagsBits.BanMembers);
      if (['timeout', 'untimeout'].includes(interaction.commandName)) hasModPerm = interaction.member && interaction.member.permissions && interaction.member.permissions.has(PermissionFlagsBits.ModerateMembers);
      
      if (!hasModPerm && !hasAdminRole && !hasAdminPerm) {
        return interaction.reply({ content: '❌ Tu n\'as pas la permission d\'utiliser cette commande de modération.', flags: MessageFlags.Ephemeral });
      }
    }
    // =======================================================

    const tickets = loadTickets();

    if (interaction.commandName === 'jouer') {
      await handleJouerCommand(interaction);
    } else if (interaction.commandName === 'stop') {
      await handleStopCommand(interaction);
    } else if (interaction.commandName === 'r') {
      await handleReplyCommand(interaction, tickets);
    } else if (interaction.commandName === 'close') {
      await closeTicket(interaction, tickets);
    } else if (interaction.commandName === 'open') {
      await handleOpenCommand(interaction, tickets);
    } else if (interaction.commandName === 'musique') {
      await handleMusiqueCommand(interaction);
    } else if (interaction.commandName === 'son') {
      await handleSonCommand(interaction);
    } else if (interaction.commandName === 'ipl') {
      await handleIplCommand(interaction);
    } else if (interaction.commandName === 'avatar') {
      await handleAvatarCommand(interaction);
    } else if (interaction.commandName === 'rolereact-setup') {
      await handleRoleReactSetupCommand(interaction);
    } else if (interaction.commandName === 'rolereact-add') {
      await handleRoleReactAddCommand(interaction);
    } else if (interaction.commandName === 'rolereact-remove') {
      await handleRoleReactRemoveCommand(interaction);
    } else if (interaction.commandName === 'clear') {
      await handleClearCommand(interaction);
    } else if (interaction.commandName === 'rappel') {
      await handleRappelCommand(interaction);
    } else if (interaction.commandName === 'warn') {
      await handleWarnCommand(interaction);
    } else if (interaction.commandName === 'kick') {
      await handleKickCommand(interaction);
    } else if (interaction.commandName === 'ban') {
      await handleBanCommand(interaction);
    } else if (interaction.commandName === 'unban') {
      await handleUnbanCommand(interaction);
    } else if (interaction.commandName === 'timeout') {
      await handleTimeoutCommand(interaction);
    } else if (interaction.commandName === 'untimeout') {
      await handleUntimeoutCommand(interaction);
    } else if (interaction.commandName === 'personnalisation') {
      await handlePersonnalisationCommand(interaction);
    } else if (interaction.commandName === 'gif') {
      await handleGifCommand(interaction);
    } else if (interaction.commandName === 'svg') {
      await handleSvgCommand(interaction);
    } else if (interaction.commandName === 'embed') {
      await handleEmbedCommand(interaction);
    } else if (interaction.commandName === 'envoyer') {
      await handleEnvoyerCommand(interaction);
    } else if (interaction.commandName === 'info') {
      await handleInfoCommand(interaction);
    } else if (interaction.commandName === 'infoaziz') {
      await handleInfoAzizCommand(interaction);
    }
  } catch (err) {
    console.error('[interactionCreate] Erreur non gérée :', err.message);
  }
});

// Empêcher le bot de crasher sur des erreurs non gérées
process.on('unhandledRejection', (err) => {
  console.error('[unhandledRejection]', err?.message ?? err);
});

client.on('error', (err) => {
  console.error('[client error]', err.message);
});

// ── Rôles-réactions : attribution / retrait automatique ──────
/**
 * Gère l'ajout ou le retrait d'une réaction sur le panneau de rôles-réactions.
 * @param {import('discord.js').MessageReaction} reaction
 * @param {import('discord.js').User} user
 * @param {'add' | 'remove'} action
 */
async function handleRoleReaction(reaction, user, action) {
  if (user.bot) return;

  const config = loadRoleReactions();
  if (!config.messageId || reaction.message.id !== config.messageId) return;

  // Résoudre les partials (réaction/message non mis en cache)
  try {
    if (reaction.partial) await reaction.fetch();
  } catch {
    return;
  }

  const emojiKey = reaction.emoji.id
    ? `<:${reaction.emoji.name}:${reaction.emoji.id}>`
    : reaction.emoji.name;
  const roleEntry = config.roles[emojiKey];
  if (!roleEntry) return;

  try {
    const guild = client.guilds.cache.get(GUILD_ID);
    const member = await guild.members.fetch(user.id);
    if (action === 'add') {
      await member.roles.add(roleEntry.roleId);
    } else {
      await member.roles.remove(roleEntry.roleId);
    }
  } catch (err) {
    console.error('[rolereact] Erreur lors de la mise à jour du rôle :', err.message);
  }
}

client.on('messageReactionAdd', (reaction, user) => handleRoleReaction(reaction, user, 'add'));
client.on('messageReactionRemove', (reaction, user) => handleRoleReaction(reaction, user, 'remove'));

// ── Connexion du bot ──────────────────────────────────────────
client.login(DISCORD_TOKEN).catch((err) => {
  console.error('[Bot] Échec de connexion :', err.message);
  process.exit(1);
});
