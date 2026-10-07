# Aziz — Bot Discord « Dictature de l'Élite Support »

Bot Discord (discord.js v14) avec une API Express pour le dashboard.

## Démarrage

```bash
npm install
cp .env.example .env   # puis renseigner les valeurs (jamais commité)
npm start              # production
npm run dev            # redémarre automatiquement à chaque modification
```

Les commandes slash sont enregistrées automatiquement à chaque démarrage
(`npm run deploy-commands` pour le faire à la main).

## Structure

```
index.js                 point d'entrée : assemble les modules puis connecte le bot
src/
  config.js              variables d'environnement et chemins des fichiers de données
  logger.js              logger (niveau réglable avec LOG_LEVEL=debug|info|warn|error)
  lifecycle.js           arrêt propre (SIGINT/SIGTERM) et gestion des erreurs du processus
  client.js              création du client Discord
  commands/<catégorie>/  UNE commande par fichier
  events/                événements Discord (ready, interactions, réactions)
  services/              logique partagée (rôles-réactions, changelog, déploiement…)
  server/                API Express du dashboard + keep-alive
  utils/                 JSON atomique, permissions, fetch avec timeout
scripts/                 scripts de maintenance à lancer à la main (voir ci-dessous)
test/                    tests (npm test)
```

## Ajouter une commande

Créer `src/commands/<catégorie>/<nom>.js` — elle est chargée, déployée et routée automatiquement :

```js
const { SlashCommandBuilder } = require('discord.js');

module.exports = {
  // access: 'admin',                                // optionnel : Administrateur ou rôle ADMIN_ROLE_ID
  // access: { mod: PermissionFlagsBits.KickMembers }, // optionnel : permission précise (ou admin)
  // global: true,                                   // optionnel : utilisable aussi en DM
  // buttons: { monAction: (interaction, type) => {} }, // optionnel : boutons "monAction-<type>-<userId>"
  data: new SlashCommandBuilder().setName('ping').setDescription('Répond pong'),
  async execute(interaction) {
    await interaction.reply('pong');
  },
};
```

## Fichiers de données

`roleReactions.json` et `logConfig.json` sont écrits de façon atomique. Si l'un d'eux est
corrompu, il est conservé sous le nom `*.corrupt-<date>` et le bot repart avec les valeurs par défaut.

## Scripts de maintenance

| Commande                                        | Rôle                                                |
| ----------------------------------------------- | --------------------------------------------------- |
| `node scripts/setup-log-channel.js`             | Crée la catégorie BOT et le salon #logs             |
| `node scripts/setup-role-panel.js`              | Crée le panneau de rôles-réactions                  |
| `node scripts/remake-role-panel.js`             | Renvoie un nouveau message de panneau               |
| `node scripts/add-role-game.js "Jeu" "emoji"`   | Ajoute un jeu au panneau                            |
| `node scripts/style-role-panel.js`              | Applique couleur / icône aux rôles du panneau       |
| `node scripts/set-profile.js "Nom" "url-image"` | Change le nom / la photo du bot                     |
| `node scripts/set-banner.js`                    | Change la bannière (`bannière.png` à la racine)     |
| `node scripts/announce-changelog.js`            | Annonce la dernière version du CHANGELOG dans #logs |

## Qualité du code

```bash
npm test             # tests (node:test)
npm run lint         # ESLint
npm run format       # Prettier
```
