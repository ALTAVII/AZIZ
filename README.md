<div align="center">

<img src="assets/aziz.png" alt="Aziz, tout sourire en djellaba rouge, un casque autour du cou et un verre de thé à la menthe à la main" width="320">

# Aziz

**Le Casaoui de ton serveur Discord.**<br>
Il modère, il accueille, il convertit tes GIF, et il débarque en vocal quand on l'appelle.

Créé par [ALTAVII](https://github.com/ALTAVII) et [IamK7l](https://github.com/IamK7l)

[Présentation](#présentation) · [Discussion vocale](#discussion-vocale-aziz-viens) · [Commandes](#commandes) · [Installation](#démarrage)

</div>

## Présentation

Aziz vient de Casablanca, et ça s'entend dès le premier mot. Il s'enflamme vite, exagère ses histoires, marchande les prix pour rire et propose un thé à la menthe à tout le monde. Il est marié à Aziza, sa princesse, et très fier de leur fils Azizou. Si on l'insulte, il a de la répartie ; si on s'excuse, il pardonne aussitôt.

Sur le serveur, il s'occupe de :

- 🎙️ **Discuter en vocal** : écris `@Aziz viens` et parle-lui. Il répond, cherche sur Google et exécute des commandes à la voix.
- 🛡️ **Modérer** : bannir, expulser, exclure temporairement, avertir ou vider un salon.
- ✈️ **Accueillir** : messages d'arrivée et de départ avec une bannière générée pour chaque membre.
- 🎭 **Distribuer les rôles** : panneaux de rôles-réactions.
- 🖼️ **Convertir des médias** : image ou vidéo en GIF, image en SVG.
- ⏰ **Rendre service** : rappels, embeds, infos sur un membre.

Il est écrit en JavaScript avec [discord.js](https://discord.js.org) v14 ; sa voix passe par Google Gemini.

## Discussion vocale (`@Aziz viens`)

Depuis un salon vocal, écrire `@Aziz viens` : le bot rejoint le salon et on lui parle en commençant par « Aziz » (« Aziz, est-ce que tu peux… »), à plusieurs si on veut. Il faut redire son nom à chaque phrase, sinon il reste silencieux. Le bruit ne le coupe pas : il faut dire « Aziz » pour l'interrompre. On peut lui demander de partir à voix haute (« Aziz, pars ») ou écrire `@Aziz pars` ; il part aussi tout seul quand le salon est vide ou après 5 minutes sans échange. Une seule discussion à la fois par serveur.

- **Configuration** : créer une clé sur [Google AI Studio](https://aistudio.google.com/apikey) et la mettre dans `.env` (`GEMINI_API_KEY`). `GEMINI_VOICE` change la voix.
- **Vie privée** : tant que le bot est là, les voix du salon sont envoyées à Google Gemini. Avec l'offre gratuite, Google peut s'en servir pour améliorer ses produits. L'audio n'est jamais enregistré.
- **Arrivées** : Aziz salue en quelques mots les personnes qui rejoignent le salon, dès qu'il y a un silence.
- **Commandes à la voix** : « Aziz, rappelle-moi dans 10 minutes de… », « Aziz, rends Thomas muet ». Les droits sont ceux des commandes slash (`access`), vérifiés sur la personne dont la voix contient l'ordre. Disponibles : `/rappel`, `/info`, `/avatar`, `/jouer`, `/stop`, `/musique`, `/son`, `/timeout`, `/untimeout`, `/warn`, `/kick` (après confirmation), et déconnecter quelqu'un du vocal (permission Déplacer des membres). `VOICE_COMMANDS=off` dans `.env` les désactive.
- **Recherche Google** : Aziz cherche sur Internet quand on lui pose une question sur l'actualité ou sur quelque chose qu'il ne connaît pas. Au-delà du quota gratuit de Google, les recherches sont payantes si la facturation est activée. `VOICE_SEARCH=off` dans `.env` la désactive.
- **Rapports** : rien n'est noté par défaut. Avec `@Aziz viens --rapport`, les phrases où on appelle Aziz et ses réponses sont notées par écrit dans `rapports/`, un fichier par discussion, et affichées dans la console en direct. Les fichiers sont effacés après 7 jours (le bot l'annonce en arrivant). Un admin reçoit les 10 derniers en privé en écrivant `@Aziz rapport`. `VOICE_REPORTS=off` dans `.env` les interdit.

## Commandes

25 commandes slash. `/help` les affiche aussi dans Discord.

**Accès** : 👤 tout le monde · 🔒 admin (permission Administrateur, ou rôle `ADMIN_ROLE_ID` sur le serveur principal `GUILD_ID`) · une permission Discord précise (les admins l'ont aussi).

### Modération

| Commande     | Options                                              | Accès                              | Rôle                                                       |
| ------------ | ---------------------------------------------------- | ---------------------------------- | ---------------------------------------------------------- |
| `/ban`       | `utilisateur`, `raison` (option.)                    | Bannir des membres                 | Bannit un utilisateur                                      |
| `/unban`     | `id`, `raison` (option.)                             | Bannir des membres                 | Débannit un utilisateur à partir de son ID                 |
| `/kick`      | `utilisateur`, `raison` (option.)                    | Expulser des membres               | Expulse un utilisateur                                     |
| `/timeout`   | `utilisateur`, `duree` (minutes), `raison` (option.) | Exclure temporairement des membres | Exclut temporairement un utilisateur                       |
| `/untimeout` | `utilisateur`                                        | Exclure temporairement des membres | Retire l'exclusion temporaire                              |
| `/warn`      | `utilisateur`, `raison`                              | 🔒                                 | Envoie un avertissement en message privé                   |
| `/clear`     | —                                                    | 🔒                                 | Vide le salon (clone puis suppression), après confirmation |

### Rôles-réactions

| Commande            | Options                                                | Accès | Rôle                                               |
| ------------------- | ------------------------------------------------------ | ----- | -------------------------------------------------- |
| `/rolereact-setup`  | `message`, `salon` (option.)                           | 🔒    | Configure le panneau de rôles                      |
| `/rolereact-add`    | `emoji`, `role`, `message`, `salon`, `label` (option.) | 🔒    | Ajoute un rôle-réaction à un panneau ou un message |
| `/rolereact-remove` | `emoji`, `message`, `salon` (option.)                  | 🔒    | Retire un rôle-réaction                            |

### Utilitaires

| Commande            | Options                                              | Accès            | Rôle                                             |
| ------------------- | ---------------------------------------------------- | ---------------- | ------------------------------------------------ |
| `/help`             | —                                                    | 👤               | Liste les commandes par catégorie                |
| `/info`             | `utilisateur`                                        | 👤               | Affiche les informations d'un utilisateur        |
| `/rappel`           | `temps` (minutes), `raison`                          | 👤               | Rappel dans le salon (perdu si le bot redémarre) |
| `/ipl`              | —                                                    | 👤               | Explique ce qu'est un IPL dans GTA V / RAGE MP   |
| `/envoyer`          | `salon`, `message`                                   | 🔒               | Envoie un message dans un salon                  |
| `/embed`            | `titre`, `description`, `couleur`, `salon` (option.) | 🔒               | Crée et envoie un embed                          |
| `/aéroport`         | —                                                    | Gérer le serveur | Configure les messages d'arrivée et de départ    |
| `/personnalisation` | —                                                    | 🔒               | Change le nom, l'avatar ou la bannière du bot    |

### Médias

| Commande  | Options                        | Accès | Rôle                                                               |
| --------- | ------------------------------ | ----- | ------------------------------------------------------------------ |
| `/avatar` | `utilisateur`                  | 👤    | Affiche la photo de profil                                         |
| `/gif`    | `fichier`, `qualité` (option.) | 👤    | Image ou vidéo en GIF (15 s de vidéo max, 10 Mo max, 15/30/50 fps) |
| `/svg`    | `fichier`                      | 👤    | Convertit une image en SVG                                         |

### Fun

| Commande   | Options       | Accès | Rôle                                                                  |
| ---------- | ------------- | ----- | --------------------------------------------------------------------- |
| `/jouer`   | —             | 👤    | Affiche dans le statut du bot qu'on joue (Valorant ou LoL), DM inclus |
| `/stop`    | —             | 👤    | Réinitialise le statut du bot, DM inclus                              |
| `/musique` | `utilisateur` | 🔒    | Rend un membre muet en vocal pendant 1 minute                         |
| `/son`     | `utilisateur` | 🔒    | Rend un membre sourd en vocal pendant 1 minute                        |

## Système `/aéroport` (Arrivée / Départ)

La commande `/aéroport` (réservée aux membres ayant la permission **Gérer le serveur**, ou administrateurs) ouvre un panneau interactif éphémère permettant de configurer indépendamment les messages d'**Arrivée** et de **Départ** :

- choix du salon textuel, de la couleur (palette prédéfinie ou code hexadécimal `#RRGGBB`), des textes (titre, description, pied de page) et activation/désactivation ;
- variables disponibles : `{user}`, `{server}`, `{memberCount}` (et `{joined}` uniquement pour le départ) ; `{user}` mentionne le membre dans la description d'arrivée et affiche son pseudo partout ailleurs ;
- aperçu (embed + bannière PNG générée via `@napi-rs/canvas`) avant validation ;
- migration transparente si le salon est vidé via `/clear`, et mise en attente + réassociation automatique si un salon configuré est supprimé puis recréé avec le même nom ;
- police personnalisée optionnelle pour les bannières : `assets/banner-font.ttf` (ou `.otf`), sinon le premier `.ttf`/`.otf` dans `assets/`, sinon police système.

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
- **Selon les commandes utilisées** : Bannir, Expulser et Exclure temporairement des membres ; Gérer les salons (`/clear`) ; Gérer les rôles et Ajouter des réactions (rôles-réactions) ; Rendre muet et Mettre en sourdine des membres (`/musique`, `/son`) ; Se connecter et Parler (discussion vocale).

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
  utils/                 JSON atomique, permissions, fetch avec timeout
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

## Fichiers de données

`roleReactions.json`, `logConfig.json` et `airportConfig.json` sont écrits de façon atomique. Si l'un d'eux est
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

Les messages de commit suivent la [norme du projet](CONTRIBUTING.md).
