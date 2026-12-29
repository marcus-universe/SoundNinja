---
title: Projets dossier
description: "Un board qui est un simple dossier : les onglets sont des dossiers, les sons des fichiers."
order: 3.5
---

# Projets dossier

Un projet dossier garde tout dans un seul dossier. Ce que tu changes dans l’app change dans le dossier, et inversement.

![À gauche le dossier du projet, à droite le board correspondant](/docs/folder-project.webp)

## Où se trouve quoi

- `project.sninja` — le fichier du projet
- `sounds` — chaque dossier est un onglet, chaque dossier dans un onglet est un groupe
- `gifs` — les images des boutons
- `.trash` — ce que tu as supprimé dans l’app

Copie un fichier audio dans le dossier d’un onglet, et son bouton apparaît. Renomme un onglet, et son dossier est renommé.

## En créer un

**Fichier → Nouveau projet** demande un dossier et le prépare.

## Convertir un projet existant

1. Ouvre le projet et choisis **Fichier → Convertir en projet dossier**.
2. Copie les sons dans le projet, ou crée des liens. Dans les deux cas, tes fichiers d’origine ne sont pas déplacés.
3. Choisis le dossier. Si ce n’est pas celui du projet, tu obtiens une copie et l’ancien projet reste tel quel.

![La fenêtre demande s’il faut copier ou lier les sons](/docs/convert.webp)

## Liens

Un son présent dans plusieurs onglets n’existe qu’une fois. Les autres onglets contiennent un petit fichier `.snlink` qui pointe vers lui. Des dossiers et des sons situés ailleurs, par exemple sur un autre disque, peuvent être liés de la même façon à l’import.

## Déplacer, sauvegarder, partager

Copie le dossier entier. La copie est autonome, même sur un autre ordinateur. Les sons liés depuis l’extérieur n’en font pas partie.
