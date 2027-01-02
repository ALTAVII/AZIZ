# Développement

Notes techniques pour les personnes qui maintiennent Aziz. Pour utiliser le bot, voir le [README](../README.md).

## Démarrage

Node.js 22.12 ou plus récent.

```bash
npm install
cp .env.example .env   # puis renseigner les valeurs
npm start              # production
npm run dev            # redémarre automatiquement à chaque modification
```

Les commandes slash sont enregistrées automatiquement à chaque démarrage
(`npm run deploy-commands` pour le faire à la main).

## Discussion vocale

- `GEMINI_API_KEY` : clé à créer sur [Google AI Studio](https://aistudio.google.com/apikey). `GEMINI_VOICE` change la voix.
- `VOICE_COMMANDS=off` désactive les commandes à la voix.
- `VOICE_SEARCH=off` désactive la recherche Google. Au-delà du quota gratuit, les recherches sont payantes si la facturation est activée.
- `VOICE_REPORTS=off` interdit les rapports. Ils sont écrits dans `rapports/` et affichés en direct dans la console.

## Musique

- `services/music/search.js` trouve le morceau, `services/music/index.js` le joue et `services/music/panel.js` affiche le message de contrôle. Aucune clé à configurer.
- Le son vient de SoundCloud, par une bibliothèque non officielle (`soundcloud.ts`), et les titres Spotify de la page publique de son lecteur intégré. Si l'un des deux change, la recherche peut casser.
- Pour le lien Spotify d'un morceau, `verify.js` télécharge jusqu'à 8 versions (15 s au maximum) et les compare à l'extrait officiel de 30 s avec `fingerprint.js`, dans un worker. Les morceaux d'une playlist ne sont pas vérifiés.
- Les flux chiffrés (DRM) et les extraits de 30 s sont ignorés.
- Discord n'enlève le casque serveur que si le bot est en vocal. S'il a été sorti de force, il l'enlève à son prochain vocal.

## Accès admin

Les commandes 🔒 sont ouvertes à la permission Administrateur, ou au rôle `ADMIN_ROLE_ID` sur le serveur principal (`GUILD_ID`).

`/personnalisation` (`access: 'home-admin'`) n'est utilisable que sur le serveur principal, car elle change le bot sur tous les serveurs. Sans `GUILD_ID`, elle est refusée partout.

## Police des bannières

Facultative : `assets/banner-font.ttf` (ou `.otf`), sinon le premier `.ttf`/`.otf` dans `assets/`, sinon police système.

## Configuration Discord requise

Dans le [portail développeur Discord](https://discord.com/developers/applications) → ton application → **Bot** :

- **Privileged Gateway Intents** :
  - **Server Members Intent** (`GuildMembers`) — requis pour recevoir les arrivées et départs (`/aéroport`).
  - **Message Content Intent** (`MessageContent`) — requis pour `/personnalisation` et la discussion vocale.
- **Permissions du bot** sur le serveur (notamment pour `/aéroport`) :
  - Voir les salons (`ViewChannel`)
  - Envoyer des messages (`SendMessages`)
  - Intégrer des liens (`EmbedLinks`)
  - Joindre des fichiers (`AttachFiles`)
- **Selon les commandes utilisées** : Bannir, Expulser et Exclure temporairement des membres ; Gérer les salons (`/clear`) ; Gérer les rôles et Ajouter des réactions (rôles-réactions) ; Rendre muet et Mettre en sourdine des membres (`/mute`, `/sourd`, et casque serveur de `/musique`) ; Se connecter et Parler (discussion vocale, musique).

## Structure

```
index.js                 point d'entrée : assemble les modules puis connecte le bot
src/
  config.js              variables d'environnement et chemins des fichiers de données
  logger.js              logger (niveau réglable avec LOG_LEVEL=debug|info|warn|error)
  lifecycle.js           arrêt propre (SIGINT/SIGTERM) et gestion des erreurs du processus
  client.js              création du client Discord
  commands/<catégorie>/  UNE commande par fichier
  events/                événements Discord (ready, interactions, réactions, arrivées / départs)
  services/              logique partagée (rôles-réactions, changelog, déploiement…)
  keepAlive.js           mini serveur HTTP de keep-alive
  utils/                 permissions, fetch avec timeout
assets/                  photo d'Aziz, police des bannières (optionnelle)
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

## Base de données

Les configurations des serveurs (`/aéroport`, rôles-réactions, salon de logs) sont dans une base MySQL ou MariaDB en ligne. Le bot crée ses deux tables (`aziz_guild_config` et `aziz_settings`) au premier démarrage.

- **Créer la base sur un panel Pterodactyl** : onglet **Databases** → **New Database**, puis recopier les informations dans `.env`. `Endpoint` donne `DB_HOST` et `DB_PORT` (les deux parties autour du `:`).
- **Connexion chiffrée** : `DB_SSL=on` vérifie le certificat de la base. `DB_SSL=self-signed` chiffre sans le vérifier, ce qu'il faut pour la plupart des MySQL 8 d'hébergeurs.
- **Anciens fichiers** : `airportConfig.json`, `roleReactions.json` et `logConfig.json`, placés à la racine, sont importés une seule fois au démarrage. Ils ne sont pas modifiés, et un serveur déjà présent dans la base garde sa configuration.
- **Base inaccessible** : le bot refuse de démarrer et affiche la raison. Si elle coupe ensuite, les commandes concernées échouent sans arrêter le bot, puis remarchent quand elle revient.
- **Tests avec une vraie base** : `TEST_DB_HOST`, `TEST_DB_PORT`, `TEST_DB_NAME`, `TEST_DB_USER` et `TEST_DB_PASSWORD`. Ils effacent les tables du bot : ne jamais y mettre la base utilisée par le bot.

## Annonces des nouveautés

Au démarrage, la dernière version du `CHANGELOG.md` est annoncée une seule fois dans le salon `LOG_CHANNEL_ID`. Sans ce réglage, c'est le salon enregistré dans la base par `scripts/setup-log-channel.js`.

## Scripts de maintenance

| Commande                                        | Rôle                                                         |
| ----------------------------------------------- | ------------------------------------------------------------ |
| `node scripts/setup-log-channel.js`             | Crée la catégorie BOT et le salon #logs                      |
| `node scripts/setup-role-panel.js`              | Crée le panneau de rôles-réactions                           |
| `node scripts/remake-role-panel.js`             | Renvoie un nouveau message de panneau                        |
| `node scripts/add-role-game.js "Jeu" "emoji"`   | Ajoute un jeu au panneau                                     |
| `node scripts/style-role-panel.js`              | Applique couleur / icône aux rôles du panneau                |
| `node scripts/set-profile.js "Nom" "url-image"` | Change le nom / la photo du bot                              |
| `node scripts/set-banner.js`                    | Change la bannière (`bannière.png` à la racine)              |
| `node scripts/set-description.js "Texte"`       | Affiche ou change la description du bot (400 caractères max) |
| `node scripts/announce-changelog.js`            | Annonce la dernière version du CHANGELOG dans #logs          |

## Qualité du code

```bash
npm test             # tests (node:test)
npm run lint         # ESLint
npm run format       # Prettier
```

Les messages de commit suivent la [norme du projet](norme-de-commit.md).
