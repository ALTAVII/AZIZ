require('../src/config');
const { Client, GatewayIntentBits } = require('discord.js');
const fs = require('fs');
const path = require('path');

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

client.once('ready', async () => {
  try {
    console.log('⏳ Upload de la bannière en cours...');
    const bannerPath = path.join(__dirname, '..', 'bannière.png');
    const bannerData = fs.readFileSync(bannerPath);
    await client.user.setBanner(bannerData);
    console.log('✅ Bannière modifiée avec succès sur Discord !');
  } catch (err) {
    if (err.code === 50035) {
      console.log('❌ Erreur: Discord limite parfois les changements de profil trop fréquents.');
    }
    console.error("Détails de l'erreur :", err.message);
  }
  process.exit(0);
});

client.login(process.env.DISCORD_TOKEN);
