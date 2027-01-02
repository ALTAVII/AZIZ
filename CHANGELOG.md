# Changelog — Aziz

Chaque nouvelle version ajoutée ici est automatiquement annoncée dans #push au redémarrage du bot.

## 1.13.0 - 2027-01-02
- Musique plus simple : écris juste `/musique` depuis un salon vocal. Aziz te rejoint et envoie un message où tout se passe.
- Clique sur « Choisir une musique », écris un titre et choisis parmi 5 versions, ou colle un lien Spotify ou SoundCloud.
- Le message affiche le morceau en cours et la suite, avec des boutons : pause, passer, mélanger et stop. Ils remplacent `/musique jouer`, `pause`, `stop`, etc.
- Pour aller plus vite : `/musique titre:`, avec des suggestions pendant que tu écris.
- Rappel : l'ancienne `/musique` (rendre muet 1 minute) s'appelle `/mute`, et `/son` s'appelle `/sourd`.

## 1.12.0 - 2027-01-01
- Musique en vocal : `/musique jouer` avec un titre, ou un lien Spotify ou SoundCloud (morceau, album, playlist). Pour la suite : `pause`, `reprendre`, `passer`, `file` et `stop`.
- Le son vient de SoundCloud : si la version officielle est protégée, Aziz joue la plus proche, parfois un remix ou une reprise.
- En musique, Aziz est en casque serveur et n'entend personne. Pour lui parler, `/musique stop` puis `@Aziz viens`.
- L'ancienne `/musique` (rendre muet 1 minute) s'appelle maintenant `/mute`, et `/son` devient `/sourd`.

## 1.11.0 - 2026-12-31
- Discussion vocale : écris `@Aziz viens` depuis un salon vocal, il te rejoint et tu peux lui parler et lui poser des questions. `@Aziz pars` pour le faire partir.
- Tant qu'il est là, les voix du salon sont envoyées à Google Gemini pour qu'il puisse répondre.

## 1.10.0 - 2026-12-12
- Ajout du système `/aéroport` : messages d'arrivée et d'au revoir configurables par serveur (salon, couleur prédéfinie ou hexadécimale, titre/description/pied de page avec variables, aperçu avant validation).
- Génération automatique de bannière PNG (`@napi-rs/canvas`) avec avatar circulaire, liseré coloré et support optionnel de police personnalisée dans `assets/`.
- Suivi automatique des salons configurés lors de `/clear` et réassociation automatique en cas de suppression puis recréation d'un salon du même nom.

## 1.9.0 - 2026-11-11
- Ajout du support des rôles-réactions sur les messages déjà existants (via `/rolereact-add`, `/rolereact-remove` et `/rolereact-setup` en fournissant un lien ou l'ID d'un message).

## 1.8.0 - 2026-07-06 par @iamk7l
- Mise à jour visuelle du profil du bot : Ajout de la nouvelle bannière personnalisée.

## 1.7.0 - 2026-07-06 par @iamk7l
- Modification du nom du bot : il s'appelle désormais "Aziz" dans les embeds et sur le serveur Discord.

## 1.6.0 - 2026-07-06 par @iamk7l
- L'annonce des nouveautés supporte désormais l'affichage de l'auteur de la mise à jour (via le "par [nom]" dans le titre).
- Simplification des embeds de tickets.
- Fix de la suppression manuelle des salons tickets.
- Ajout de la commande /warn.

## 1.5.0 - 2026-07-06
- Renommage de la catégorie de tickets : "🎫 Tickets" devient "▬▬▬🎫 Tickets ▬▬▬" pour uniformiser le style avec la catégorie BOT.

## 1.4.0 - 2026-07-06
- Ajout de la commande /rappel [temps] [raison] : programme un rappel qui ping l'auteur dans le même salon une fois le délai (en minutes) écoulé.

## 1.3.0 - 2026-07-06
- Ajout de la commande /clear : vide entièrement un salon (clone + suppression de l'original), avec confirmation obligatoire par boutons avant exécution.

## 1.2.0 - 2026-07-06
- Test du système de push automatique : ce message confirme que #push fonctionne correctement.

## 1.1.0 - 2026-07-06
- Ajout du salon #logs (catégorie ▬▬▬🤖 BOT ▬▬▬) avec annonce automatique des nouveautés du bot.

## 1.0.0 - 2026-06-20
- Version initiale : système de tickets par DM, commandes de modération, rôles-réactions.
