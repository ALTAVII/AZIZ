<div align="center">

<img src="assets/aziz.png" alt="Aziz, tout sourire en djellaba rouge, un casque autour du cou et un verre de thé à la menthe à la main" width="320">

# Aziz

**Le Casaoui de ton serveur Discord.**<br>
Il modère, il accueille, il convertit tes GIF, et il débarque en vocal quand on l'appelle.

Créé par

<a href="https://github.com/ALTAVII"><img src="https://img.shields.io/badge/ALTAVII-181717?style=for-the-badge&logo=github&logoColor=white" alt="ALTAVII" height="28"></a>
<a href="https://github.com/IamK7l"><img src="https://img.shields.io/badge/IamK7l-181717?style=for-the-badge&logo=github&logoColor=white" alt="IamK7l" height="28"></a>

<a href="https://discord.com/oauth2/authorize?client_id=1523726627878604981&scope=bot%20applications.commands&permissions=1099812695126"><img src="https://img.shields.io/badge/Ajouter%20Aziz%20%C3%A0%20mon%20serveur-5865F2?style=for-the-badge&logo=discord&logoColor=white" alt="Ajouter Aziz à mon serveur" height="40"></a>

<a href="#présentation"><img src="https://img.shields.io/badge/Pr%C3%A9sentation-B3261E?style=for-the-badge" alt="Présentation" height="28"></a>
<a href="#inviter-aziz"><img src="https://img.shields.io/badge/Inviter%20Aziz-327135?style=for-the-badge" alt="Inviter Aziz" height="28"></a>
<a href="#discussion-vocale-aziz-viens"><img src="https://img.shields.io/badge/Discussion%20vocale-B3261E?style=for-the-badge" alt="Discussion vocale" height="28"></a>
<a href="#commandes"><img src="https://img.shields.io/badge/Commandes-327135?style=for-the-badge" alt="Commandes" height="28"></a>
<a href="#licence"><img src="https://img.shields.io/badge/Licence-B3261E?style=for-the-badge" alt="Licence" height="28"></a>

</div>

## Présentation

Aziz vient de Casablanca, et ça s'entend dès le premier mot. Il s'enflamme vite, exagère ses histoires, marchande les prix pour rire et propose un thé à la menthe à tout le monde. Il est marié à Aziza, sa princesse, et très fier de leur fils Azizou. Si on l'insulte, il a de la répartie ; si on s'excuse, il pardonne aussitôt.

Sur le serveur, il s'occupe de :

- 🎙️ **Discuter en vocal** : écris `@Aziz viens` et parle-lui. Il répond, cherche sur Google et exécute des commandes à la voix.
- 🎵 **Mettre de la musique** : `/musique`, puis choisis un titre ou colle un lien Spotify ou SoundCloud.
- 🛡️ **Modérer** : bannir, expulser, exclure temporairement, avertir ou vider un salon.
- ✈️ **Accueillir** : messages d'arrivée et de départ avec une bannière générée pour chaque membre.
- 🎭 **Distribuer les rôles** : panneaux de rôles-réactions.
- 🖼️ **Convertir des médias** : image ou vidéo en GIF, image en SVG.
- ⏰ **Rendre service** : rappels, embeds, infos sur un membre.

Il est écrit en JavaScript avec discord.js v14 ; sa voix passe par Google Gemini.

<a href="https://discord.js.org"><img src="https://img.shields.io/badge/discord.js-5865F2?style=for-the-badge&logo=discord&logoColor=white" alt="discord.js" height="28"></a>

## Inviter Aziz

<a href="https://discord.com/oauth2/authorize?client_id=1523726627878604981&scope=bot%20applications.commands&permissions=1099812695126"><img src="https://img.shields.io/badge/Ajouter%20Aziz%20%C3%A0%20mon%20serveur-5865F2?style=for-the-badge&logo=discord&logoColor=white" alt="Ajouter Aziz à mon serveur" height="40"></a>

1. Clique sur le bouton ci-dessus.
2. Choisis ton serveur (il te faut la permission **Gérer le serveur**) et valide les permissions.
3. Pour les rôles-réactions et la modération, place le rôle d'Aziz **au-dessus** des rôles qu'il doit gérer.
4. Tape `/help` pour voir ce qu'il sait faire, ou `@Aziz viens` depuis un salon vocal.

Rien à installer : Aziz est déjà hébergé. Tu peux décocher les permissions des fonctions que tu n'utilises pas.

## Discussion vocale (`@Aziz viens`)

Depuis un salon vocal, écrire `@Aziz viens` : le bot rejoint le salon et on lui parle en commençant par « Aziz » (« Aziz, est-ce que tu peux… »), à plusieurs si on veut. Il faut redire son nom à chaque phrase, sinon il reste silencieux. Le bruit ne le coupe pas : il faut dire « Aziz » pour l'interrompre. On peut lui demander de partir à voix haute (« Aziz, pars ») ou écrire `@Aziz pars` ; il part aussi tout seul quand le salon est vide ou après 5 minutes sans échange. Une seule discussion à la fois par serveur.

- **Vie privée** : tant que le bot est là, les voix du salon sont envoyées à Google Gemini. Avec l'offre gratuite, Google peut s'en servir pour améliorer ses produits. L'audio n'est jamais enregistré.
- **Arrivées** : Aziz salue en quelques mots les personnes qui rejoignent le salon, dès qu'il y a un silence.
- **Commandes à la voix** : « Aziz, rappelle-moi dans 10 minutes de… », « Aziz, rends Thomas muet ». Les droits sont ceux des commandes slash, vérifiés sur la personne dont la voix contient l'ordre. Disponibles : `/rappel`, `/info`, `/avatar`, `/jouer`, `/stop`, `/mute`, `/sourd`, `/timeout`, `/untimeout`, `/warn`, `/kick` (après confirmation), et déconnecter quelqu'un du vocal (permission Déplacer des membres).
- **Changer de voix** : « Aziz, chuchote », et il parle tout bas jusqu'à « Aziz, parle normalement ». « Aziz, crie » vaut pour une seule réponse. Il rigole aussi tout seul quand c'est drôle.
- **Recherche Google** : Aziz cherche sur Internet quand on lui pose une question sur l'actualité ou sur quelque chose qu'il ne connaît pas.
- **Rapports** : rien n'est noté par défaut. Avec `@Aziz viens --rapport`, les phrases où on appelle Aziz et ses réponses sont notées par écrit, un fichier par discussion. Les fichiers sont effacés après 7 jours (le bot l'annonce en arrivant). Un admin reçoit les 10 derniers en privé en écrivant `@Aziz rapport`.

## Musique (`/musique`)

Depuis un salon vocal, `/musique` : Aziz arrive et envoie un message avec le morceau en cours, la suite et des boutons (choisir une musique, pause, passer, mélanger, stop). On écrit un titre, ou on colle le lien Spotify d'un morceau, et on choisit parmi 5 versions. Pour un lien Spotify, Aziz écoute les versions trouvées et les compare à l'extrait officiel : l'original (✅ vérifié) passe devant les remix, les instrumentales et les versions accélérées. Les liens SoundCloud, les albums et les playlists sont ajoutés directement. `/musique titre:` lance un morceau directement, avec des suggestions pendant la saisie. Seules les personnes dans le vocal avec lui peuvent cliquer. La file contient 100 morceaux au maximum, et on ne lit que les 100 premiers titres environ d'une playlist Spotify.

- **Pas de discussion en musique** : Aziz se met en casque serveur et n'entend personne. Il l'enlève en partant. Musique et `@Aziz viens` ne marchent pas en même temps.
- **D'où vient le son** : Spotify ne fournit pas l'audio. Aziz y lit le titre et cherche le morceau sur SoundCloud. Les versions officielles protégées sont écartées : il joue alors la version la plus proche, parfois mise en ligne par un fan ou remixée.
- **Départ** : avec le bouton ⏹️, quand le salon est vide, ou après 3 minutes sans morceau.

## Commandes

26 commandes slash. `/help` les affiche aussi dans Discord.

**Accès** : 👤 tout le monde · 🔒 administrateurs du serveur · une permission Discord précise (les admins l'ont aussi).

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

| Commande            | Options                                              | Accès             | Rôle                                                                       |
| ------------------- | ---------------------------------------------------- | ----------------- | -------------------------------------------------------------------------- |
| `/help`             | —                                                    | 👤                | Liste les commandes par catégorie                                          |
| `/info`             | `utilisateur`                                        | 👤                | Affiche les informations d'un utilisateur                                  |
| `/rappel`           | `temps` (minutes), `raison`                          | 👤                | Rappel dans le salon (perdu si le bot redémarre)                           |
| `/ipl`              | —                                                    | 👤                | Explique ce qu'est un IPL dans GTA V / RAGE MP                             |
| `/envoyer`          | `salon`, `message`                                   | 🔒                | Envoie un message dans un salon                                            |
| `/embed`            | `titre`, `description`, `couleur`, `salon` (option.) | 🔒                | Crée et envoie un embed                                                    |
| `/aéroport`         | —                                                    | Gérer le serveur  | Configure les messages d'arrivée et de départ                              |
| `/personnalisation` | —                                                    | Serveur principal | Réservée à l'équipe d'Aziz : change le nom, l'avatar ou la bannière du bot |

### Médias

| Commande  | Options                        | Accès | Rôle                                                               |
| --------- | ------------------------------ | ----- | ------------------------------------------------------------------ |
| `/avatar` | `utilisateur`                  | 👤    | Affiche la photo de profil                                         |
| `/gif`    | `fichier`, `qualité` (option.) | 👤    | Image ou vidéo en GIF (15 s de vidéo max, 10 Mo max, 15/30/50 fps) |
| `/svg`    | `fichier`                      | 👤    | Convertit une image en SVG                                         |

### Fun

| Commande   | Options           | Accès | Rôle                                                                  |
| ---------- | ----------------- | ----- | --------------------------------------------------------------------- |
| `/jouer`   | —                 | 👤    | Affiche dans le statut du bot qu'on joue (Valorant ou LoL), DM inclus |
| `/stop`    | —                 | 👤    | Réinitialise le statut du bot, DM inclus                              |
| `/musique` | `titre` (option.) | 👤    | Joue de la musique en vocal                                           |
| `/mute`    | `utilisateur`     | 🔒    | Rend un membre muet en vocal pendant 1 minute                         |
| `/sourd`   | `utilisateur`     | 🔒    | Rend un membre sourd en vocal pendant 1 minute                        |

## Système `/aéroport` (Arrivée / Départ)

La commande `/aéroport` (réservée aux membres ayant la permission **Gérer le serveur**, ou administrateurs) ouvre un panneau interactif éphémère permettant de configurer indépendamment les messages d'**Arrivée** et de **Départ** :

- choix du salon textuel, de la couleur (palette prédéfinie ou code hexadécimal `#RRGGBB`), des textes (titre, description, pied de page) et activation/désactivation ;
- variables disponibles : `{user}`, `{server}`, `{memberCount}` (et `{joined}` uniquement pour le départ) ; `{user}` mentionne le membre dans la description d'arrivée et affiche son pseudo partout ailleurs ;
- aperçu (embed + bannière PNG générée) avant validation ;
- migration transparente si le salon est vidé via `/clear`, et mise en attente + réassociation automatique si un salon configuré est supprimé puis recréé avec le même nom.

## Licence

© 2026-2027 ALTAVII et IamK7l. **Tous droits réservés.**

Tu peux consulter ce dépôt et inviter Aziz sur ton serveur. Copier, modifier, héberger ou redistribuer le code, l'image ou le personnage est interdit sans notre accord écrit. Les détails sont dans la licence.

<a href="LICENSE"><img src="https://img.shields.io/badge/Lire%20la%20licence-B3261E?style=for-the-badge" alt="Lire la licence" height="28"></a>
<a href="https://github.com/ALTAVII"><img src="https://img.shields.io/badge/ALTAVII-181717?style=for-the-badge&logo=github&logoColor=white" alt="ALTAVII" height="28"></a>
<a href="https://github.com/IamK7l"><img src="https://img.shields.io/badge/IamK7l-181717?style=for-the-badge&logo=github&logoColor=white" alt="IamK7l" height="28"></a>
