---
title: Éditeur d’enregistrement
description: Capturer le micro ou l’audio du PC, éditer le clip et le poser sur ton board.
order: 6
---

# Éditeur d’enregistrement

Enregistre un clip dans SoundNinja, coupe-le, puis importe-le sur un onglet ou enregistre-le dans un fichier. Ouvre l’éditeur avec le bouton **Enregistrer** dans la barre du lecteur.

![Un enregistrement dans l’éditeur avec une sélection et deux clips en attente](/docs/record-editor.webp)

## Choisir une entrée

Dans **Paramètres → Audio** :

- **Périphériques d’entrée** — microphone
- **Périphériques de sortie (audio PC)** — loopback de ce que le PC joue
- **Volume d’entrée** — gain de capture de 0 % à 200 %

Le bouton Enregistrer utilise le périphérique choisi ici.

## Éditer la prise

- Glisse sur la forme d’onde pour sélectionner, clique pour placer la tête de lecture, fais défiler pour zoomer. Dessous, l’enregistrement entier est affiché en petit.
- **Plein écran** (F) ne laisse que la forme d’onde et ses outils.
- Touches : Espace lance la lecture, I et O placent le début et la fin de la sélection, les flèches déplacent la tête de lecture.
- Couper à la sélection ou la supprimer, normaliser, réduire le bruit.
- Annuler et rétablir sur plusieurs étapes.

## Enregistrer ou importer

1. Ajoute l’enregistrement entier ou une sélection à la liste de clips et donne un nom à chacun.
2. Choisis l’onglet et le groupe sous la liste. **Nouvel onglet…** et **Nouveau groupe…** les créent au passage.
3. Appuie sur **Importer**.

**Enregistrer dans un fichier…** écrit l’enregistrement, la sélection ou un clip dans un fichier WAV. Rien n’est ajouté au board.

## Séparation de stems (optionnel)

Les builds officiels Windows, macOS et Linux livrent la fonction **stems**. Le Record Editor peut garder les **voix** ou la **musique** avec BS-RoFormer.

Ouvre **Stems** et choisis ce qu’il faut garder. Une barre montre l’avancement et le temps restant approximatif, **Annuler** arrête tout. Il faut environ 2,5 Go de mémoire libre ; s’il y en a beaucoup, l’app en utilise plus pour un meilleur résultat.

Le modèle fait environ 158 MB et n’est **pas** inclus dans l’installateur. Télécharge-le depuis **Paramètres → Performances et stockage → Séparation de stems**, ou accepte l’invite au premier lancement. L’installateur Windows peut aussi proposer de télécharger le modèle au premier démarrage.

Les builds source custom ont besoin d’un flag extra (`tauri:serve:stems` / `tauri:build:stems`).
