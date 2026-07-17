// ============================================================
// style-role-panel.js — Applique une couleur et un emoji (icône
// de rôle) à chaque rôle du panneau de rôles-réactions.
// Usage : node style-role-panel.js
// ============================================================

require('dotenv').config();

const { Client, GatewayIntentBits } = require('discord.js');
const fs = require('fs');
const path = require('path');

const TOKEN    = process.env.DISCORD_TOKEN;
const GUILD_ID = process.env.GUILD_ID;

const ROLE_REACTIONS_FILE = path.join(__dirname, 'roleReactions.json');

// Couleur adaptée à chaque jeu (hex Discord)
const COLORS = {
  'League of Legends': 0x0ac8b9, // teal LoL
  'Valorant': 0x5865f2,          // bleu Valorant
  'Fortnite': 0x8c52ff,          // violet Fortnite
  'Minecraft': 0x5e7c16,         // vert herbe
  'Meccha Chameleon': 0x2ecc71,  // vert caméléon
  'Among Us': 0xc51111,          // rouge imposteur
};

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

client.once('clientReady', async () => {
  try {
    const config = JSON.parse(fs.readFileSync(ROLE_REACTIONS_FILE, 'utf-8'));
    const guild = await client.guilds.fetch(GUILD_ID);
    await guild.roles.fetch();

    for (const [emoji, data] of Object.entries(config.roles)) {
      const role = guild.roles.cache.get(data.roleId);
      if (!role) {
        console.log(`⚠️ Rôle introuvable pour ${data.label}`);
        continue;
      }

      const color = COLORS[data.label] ?? 0x5865f2;

      try {
        await role.edit({ color, unicodeEmoji: emoji });
        console.log(`✅ ${data.label} : couleur + emoji appliqués`);
      } catch (err) {
        // Le serveur n'a peut-être pas le niveau de boost requis pour les icônes de rôle
        try {
          await role.edit({ color });
          console.log(`✅ ${data.label} : couleur appliquée (emoji impossible — ${err.message})`);
        } catch (err2) {
          console.log(`❌ ${data.label} : échec (${err2.message})`);
        }
      }
    }
  } catch (err) {
    console.error('❌ Erreur :', err.message);
  } finally {
    client.destroy();
    process.exit(0);
  }
});

client.login(TOKEN);
