// ============================================================
// auth.js — OAuth2 Discord (connexion au dashboard) + middleware d'authentification
// ============================================================

const express = require('express');
const { CLIENT_ID, CLIENT_SECRET, DASHBOARD_CALLBACK_URL } = require('../config');
const { DISCORD_API, checkDashboardAccess } = require('./access');
const { fetchWithTimeout } = require('../utils/http');
const { createLogger } = require('../logger');

const log = createLogger('OAuth2');

/**
 * Middleware : le header Authorization contient le token d'accès OAuth2 de l'utilisateur.
 * Renseigne `req.user` si l'utilisateur a accès au dashboard.
 */
async function verifyDashboardAuth(req, res, next) {
  const token = req.headers.authorization;
  if (!token) return res.status(401).json({ error: 'Non autorisé' });

  try {
    const userRes = await fetchWithTimeout(`${DISCORD_API}/users/@me`, {
      headers: { authorization: `Bearer ${token}` },
    });
    if (!userRes.ok) return res.status(401).json({ error: 'Token invalide ou expiré' });
    const user = await userRes.json();

    const access = await checkDashboardAccess(user.id);
    if (!access.ok) {
      return access.reason === 'not_member'
        ? res.status(403).json({ error: 'Non autorisé sur le serveur' })
        : res.status(403).json({ error: 'Accès refusé' });
    }

    req.user = user;
    next();
  } catch (e) {
    log.error('Erreur middleware :', e);
    res.status(500).json({ error: 'Erreur serveur' });
  }
}

function avatarUrlFor(user) {
  if (user.avatar) return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png`;
  const index = user.discriminator ? user.discriminator % 5 : (BigInt(user.id) >> 22n) % 6n;
  return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
}

function createAuthRouter() {
  const router = express.Router();

  // POST /api/auth/discord — échange le code OAuth2 contre un token, après vérification du rôle
  router.post('/discord', async (req, res) => {
    const code = req.body.code;
    if (!code) {
      return res.status(400).json({ error: 'Aucun code fourni' });
    }

    log.info('Code reçu depuis le Dashboard');

    try {
      const params = new URLSearchParams({
        client_id: CLIENT_ID,
        client_secret: CLIENT_SECRET,
        grant_type: 'authorization_code',
        code,
        redirect_uri: req.body.redirectUri || DASHBOARD_CALLBACK_URL,
      });

      const tokenResponse = await fetchWithTimeout(`${DISCORD_API}/oauth2/token`, {
        method: 'POST',
        body: params,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      });

      if (!tokenResponse.ok) {
        log.error('Erreur Token :', await tokenResponse.text());
        return res.status(tokenResponse.status).json({ error: "Échec de l'échange du token" });
      }

      const tokenData = await tokenResponse.json();

      const userResponse = await fetchWithTimeout(`${DISCORD_API}/users/@me`, {
        headers: { authorization: `${tokenData.token_type} ${tokenData.access_token}` },
      });

      if (!userResponse.ok) {
        log.error('Erreur fetch user :', await userResponse.text());
        return res.status(userResponse.status).json({ error: 'Échec de la récupération des infos utilisateur' });
      }

      const userData = await userResponse.json();

      let access;
      try {
        access = await checkDashboardAccess(userData.id);
      } catch (err) {
        log.error('Erreur vérification rôle :', err);
        return res.status(500).json({ error: 'Erreur lors de la vérification de vos permissions' });
      }

      if (!access.ok) {
        return access.reason === 'not_member'
          ? res.status(403).json({ error: "Vous n'êtes pas sur le serveur Discord requis." })
          : res.status(403).json({
              error: "Accès refusé : vous n'avez pas le rôle requis pour accéder au pannel.",
            });
      }

      return res.json({
        id: userData.id,
        username: userData.username,
        avatarUrl: avatarUrlFor(userData),
        token: tokenData.access_token,
      });
    } catch (err) {
      log.error('Erreur :', err);
      return res.status(500).json({ error: 'Erreur interne du serveur' });
    }
  });

  return router;
}

module.exports = { createAuthRouter, verifyDashboardAuth };
