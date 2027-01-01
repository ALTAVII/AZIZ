// ============================================================
// set-description.js — Affiche ou modifie la description du bot (« À propos de moi »)
//
// Usage :
//   node scripts/set-description.js                      (affiche la description actuelle)
//   node scripts/set-description.js "Nouvelle description"
// ============================================================

require('../src/config');

const { REST, Routes } = require('discord.js');

const MAX_LENGTH = 400; // limite de Discord

async function main() {
  const description = process.argv[2];
  const rest = new REST().setToken(process.env.DISCORD_TOKEN);

  const current = await rest.get(Routes.currentApplication());
  console.log(`Application : ${current.name} (${current.id})`);
  console.log(`Description actuelle :\n${current.description || '(vide)'}\n`);
  if (!description) return;

  if (description.length > MAX_LENGTH) {
    throw new Error(`description trop longue (${description.length} caractères, ${MAX_LENGTH} maximum)`);
  }

  const updated = await rest.patch(Routes.currentApplication(), { body: { description } });
  console.log(`✅ Nouvelle description :\n${updated.description}`);
}

main().catch((err) => {
  console.error('❌ Erreur :', err.message);
  process.exitCode = 1;
});
