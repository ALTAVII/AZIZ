# Norme de commit

Tous les messages de commit du projet suivent cette norme, **en français**.

## Format

```
type(portée): description

Corps facultatif : pourquoi ce changement, et ce qu'il faut savoir.
```

## Types

| Type           | Quand l'utiliser                                            |
| -------------- | ----------------------------------------------------------- |
| `ajout`        | Nouvelle commande ou nouvelle fonctionnalité                |
| `amélioration` | Une fonctionnalité existante change ou devient meilleure    |
| `correction`   | Un bug est corrigé                                          |
| `retrait`      | Une fonctionnalité ou un fichier est supprimé               |
| `refonte`      | Le code est réorganisé, sans changement visible             |
| `doc`          | README, changelog, commentaires                             |
| `test`         | Ajout ou modification de tests                              |
| `entretien`    | Dépendances, configuration, outils                          |
| `fusion`       | Fusion de branches (remplace le message automatique de Git) |
| `annulation`   | Retour en arrière sur un commit (remplace celui de Git)     |

## Portée

Facultative, entre parenthèses : la partie du bot concernée. Par exemple `vocal`, `aéroport`, `gif`, `rôles`, `modération`, `statut` ou `aide`.

## Règles

1. La description dit ce que le commit change vraiment : on doit comprendre sans ouvrir le code.
2. La première ligne fait 100 caractères au maximum, sans point final.
3. Une ligne vide sépare la première ligne du corps.
4. Un commit porte sur un seul sujet. S'il en faut deux pour le décrire, faire deux commits.
5. Les noms de commandes, de fichiers et de variables s'écrivent tels quels : `/gif`, `index.js`, `GEMINI_API_KEY`.
6. Pas de message vide de sens : « test », « aaa », « changements », « maj ».

## Exemples

| ❌ À éviter            | ✅ À écrire                                                |
| ---------------------- | ---------------------------------------------------------- |
| `gif`                  | `ajout(gif): convertit aussi les vidéos`                   |
| `fix bug`              | `correction(statut): seul le joueur en cours peut arrêter` |
| `update`               | `entretien: met à jour sharp`                              |
| `plein de changements` | un commit par changement                                   |
