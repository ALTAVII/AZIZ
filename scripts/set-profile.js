// ============================================================
// set-profile.js — Modifier le nom et/ou la photo du bot
//
// Usage :
//   node scripts/set-profile.js "Nouveau Nom"
//   node scripts/set-profile.js "Nouveau Nom" "https://url-de-limage.png"
//   node scripts/set-profile.js "" "https://url-de-limage.png"  (photo seule)
// ============================================================

require('../src/config');

const { Client, GatewayIntentBits } = require('discord.js');
const https = require('https');
const http = require('http');

const newName = process.argv[2] || '';
const avatarUrl = process.argv[3] || '';

if (!newName && !avatarUrl) {
  console.error('Usage : node scripts/set-profile.js "Nouveau Nom" "https://url-image.png"');
  console.error('Au moins un des deux paramètres est requis.');
  process.exit(1);
}

/**
 * Télécharge une image depuis une URL et retourne un Buffer
 * @param {string} url
 * @returns {Promise<Buffer>}
 */
function fetchImage(url) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https') ? https : http;
    lib
      .get(url, (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => resolve(Buffer.concat(chunks)));
        res.on('error', reject);
      })
      .on('error', reject);
  });
}

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

client.once('ready', async () => {
  console.log(`Bot connecté : ${client.user.tag}`);

  try {
    const updates = {};

    if (newName) {
      updates.username = newName;
      console.log(`Changement du nom → "${newName}"...`);
    }

    if (avatarUrl) {
      console.log(`Téléchargement de la photo depuis ${avatarUrl}...`);
      const imageBuffer = await fetchImage(avatarUrl);
      updates.avatar = imageBuffer;
      console.log('Photo téléchargée.');
    }

    await client.user.edit(updates);

    console.log(`✅ Profil mis à jour !`);
    if (newName) console.log(`   Nom    : ${newName}`);
    if (avatarUrl) console.log(`   Photo  : ${avatarUrl}`);
  } catch (err) {
    console.error('❌ Erreur lors de la mise à jour du profil :', err.message);
    if (err.message.includes('USERNAME_TOO_MANY_REQUESTS')) {
      console.error('⏳ Trop de changements de nom récents. Attends quelques heures.');
    }
  }

  client.destroy();
  process.exit(0);
});

client.login(process.env.DISCORD_TOKEN).catch((err) => {
  console.error('Échec de connexion :', err.message);
  process.exit(1);
});
