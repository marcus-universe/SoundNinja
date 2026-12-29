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

## Projets d’anciennes versions

Chaque projet a maintenant son propre dossier. Quand tu ouvres un projet d’une ancienne version, l’app demande une seule fois :

1. Choisis le nom et l’emplacement du dossier.
2. Copie les sons dedans (**Copier**), ou laisse-les où ils sont avec des liens (**Lier**). La fenêtre indique la place que prend une copie.
3. Appuie sur **Créer le dossier**.

L’ancien fichier de projet et tes sons d’origine restent tels quels. Si tu rouvres l’ancien fichier, l’app propose le dossier qui existe déjà.

![La fenêtre demande le nom du dossier et s’il faut copier ou lier les sons](/docs/convert.webp)

**Fichier → Enregistrer sous** crée aussi un dossier, avec tous les sons et toutes les images. **Édition → Ouvrir le dossier du projet** montre le dossier du projet ouvert.

## Liens

Un son présent dans plusieurs onglets n’existe qu’une fois. Les autres onglets contiennent un petit fichier `.snlink` qui pointe vers lui. Des dossiers et des sons situés ailleurs, par exemple sur un autre disque, peuvent être liés de la même façon à l’import.

## Déplacer, sauvegarder, partager

Copie le dossier entier. La copie est autonome, même sur un autre ordinateur. Les sons liés depuis l’extérieur n’en font pas partie.
