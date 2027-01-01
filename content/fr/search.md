---
title: Recherche et filtres
description: Trouver des sons par nom, tag, type de fichier ou à la voix, et trier le board.
order: 4.1
---

# Recherche et filtres

Appuie sur **Rechercher** dans la barre latérale ou sur `Ctrl+F`. Le champ de recherche s’ouvre au-dessus du board, les filtres à côté.

![Le champ de recherche avec des suggestions, les filtres à côté](/docs/search.webp)

## Taper

Pendant la saisie, des suggestions tirées de ton propre board apparaissent : mots communs à plusieurs sons, sons, tags et types de fichier. Choisis avec les flèches et Entrée, ou à la souris. Les accents et les majuscules ne comptent pas.

## Filtrer

- **Tags** — un son s’affiche s’il a l’un des tags choisis.
- **Types de fichier** — MP3, WAV, OGG, etc., avec le nombre de sons de chaque type.
- Texte, tags et types se combinent : un son doit correspondre aux trois.

Ce qui est actif s’affiche en puces sous le champ de recherche. Un clic retire une puce, **Réinitialiser** efface tout. Dans une fenêtre étroite, les filtres glissent par-dessus le board.

## Trier

**Ordre personnalisé** est ton propre rangement, avec les groupes. **Nom**, **Date d’ajout**, **Durée** et **Taille** montrent une seule liste triée, sans groupes.

## Rechercher à la voix

Appuie sur le micro dans le champ de recherche, dis le nom d’un son et fais une pause. La recherche démarre toute seule. Si elle n’entend rien pendant environ quatre secondes, elle s’arrête. Appuie sur le micro pour arrêter l’écoute tout de suite ; `Échap`, ou simplement taper du texte, annule la reconnaissance.

La première fois, Sound Ninja t’amène à **Paramètres → Performances et stockage → Recherche vocale**. Télécharges-y un modèle vocal. Il ne fait pas partie de l’app et tu peux le supprimer à tout moment. Ensuite, tout marche hors ligne : ce que tu dis ne quitte pas ton ordinateur.

Il y a trois modèles. Sound Ninja en recommande un pour la langue de l’app. En français, c’est Whisper, le seul des trois qui le comprend :

- **Moonshine Small** (120 à 140 Mo) — Rapide et précis. Langues : anglais, allemand, espagnol, japonais.
- **Moonshine Tiny** (30 à 45 Mo) — Le plus rapide, pour les ordinateurs peu puissants. Langues : anglais, allemand, espagnol, japonais, chinois.
- **Whisper Base** (environ 60 Mo) — Connaît toutes les langues de l’app ; prend environ une seconde. Langues : toutes.

![Les paramètres de la recherche vocale avec le bouton de téléchargement](/docs/voice-search.webp)

La version Linux pour ARMv7 n’a pas la recherche vocale.
