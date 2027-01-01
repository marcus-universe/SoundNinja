---
title: Organiser les sons
description: Tags, filtres, onglets, groupes, tri, sélection multiple, volume et raccourcis.
order: 4
---

# Organiser les sons

SoundNinja est conçu pour les grandes bibliothèques. **Tags et filtres**, onglets, recherche, sélection multiple et raccourcis — le clip dont tu as besoin est à un clic (ou une touche) près.

## Onglets

- Ajoute un onglet avec **Ajouter un onglet**. Donne-lui une couleur pour scanner la barre vite.
- La vue **Tous** montre chaque son à travers les onglets.
- Un son peut appartenir à **un ou plusieurs onglets**. Clic droit sur un son et utilise **Déplacer vers l’onglet** pour l’assigner.

Les transitions d’onglets sont dans **Paramètres → Apparence → Interface** : Slide, Fade, Boutons un par un, ou Aucune.

![L’onglet Memes avec les groupes Classics et Animals](/docs/tabs.webp)

## Groupes

Un groupe est un cadre avec un nom pour les sons qui vont ensemble.

- Clic droit sur l’espace vide du board pour **Ajouter un groupe**. Clic droit sur son nom pour le renommer, le colorer ou le retirer.
- Glisse un groupe par son nom, ses sons suivent. Dépose des sons dedans ou sors-les.
- Règle la couleur de bordure, du nom et de fond, ainsi que l’alignement des boutons, ou garde le défaut de l’onglet.

### Côte à côte

Tire le bord droit d’un groupe pour le rétrécir. Les autres groupes remplissent la place à côté, sans trous. Un double-clic sur le bord revient à l’automatique. Le même réglage se trouve dans le menu du clic droit, sous **Largeur**. Dans une fenêtre étroite ou sur un téléphone, les groupes sont l’un sous l’autre.

### Replier

Clique sur le nom d’un groupe pour le replier, et encore une fois pour le déplier. Replié, il montre toujours combien de sons il contient et si l’un d’eux joue. Glisse un son dessus, et il s’ouvre. **Replier tous les groupes** et **Déplier tous les groupes** sont dans le menu du clic droit. Le projet retient ce qui est replié.

## Tags

Les tags traversent les onglets. Un son peut en avoir plusieurs, et leurs noms s’affichent sur les boutons.

1. Ouvre **Rechercher** dans la barre latérale. Les filtres s’ouvrent à côté du board.
2. Appuie sur **Modifier les tags**, puis ajoute, renomme, recolore ou supprime des tags. **Terminé** ferme la liste.
3. Clic droit sur un son → **Tags**, et coche ceux qu’il doit porter.

![L’éditeur de tags à côté du board](/docs/tags.webp)

Pour masquer les noms sur les boutons : **Paramètres → Apparence → Boutons** (**Afficher les badges de tags**).

Filtrer par tag ou type de fichier et trier le board : [Recherche et filtres](/docs/search).

## Réordonner

Active le glisser-déposer dans **Paramètres → Commandes → Comportement** (**Réorganiser par glisser-déposer**). Puis glisse sons et groupes en place. Le réordonnancement s’applique en **Ordre personnalisé**.

### Placer les boutons librement

Active **Placer les boutons librement** dans **Paramètres → Commandes → Comportement**. Les boutons restent alors là où tu les déposes, et chaque groupe garde sa propre disposition.

- Pendant le glissement, un bouton s’aligne sur ses voisins. Maintiens **Alt** pour l’éviter.
- Tire le bord inférieur d’un groupe pour régler sa hauteur. Un double-clic revient à l’automatique.
- Clic droit sur l’espace vide du board → **Réaligner les boutons** les remet en rangées.

Le projet enregistre les places et les hauteurs. Si tu désactives le réglage, les boutons s’alignent comme avant ; si tu le réactives, ils reprennent leur place. Pendant une recherche et dans l’interface web, les boutons sont en rangées.

### Boutons plus étroits

Active **Adapter la largeur des boutons au nom** dans **Paramètres → Apparence → Boutons**. Les boutons au nom court rétrécissent au lieu de laisser du vide à côté.

## Sélection multiple

Aucun mode à activer avant. Maintiens une touche et clique :

- **Ctrl+clic** (**Cmd+clic** sur macOS) ajoute ou retire un son
- **Maj+clic** sélectionne tout, du dernier son jusqu’à celui-ci
- Au clavier, **Ctrl+Entrée** et **Maj+Entrée** font la même chose sur le son qui a le focus
- Clique sur l’espace vide du board pour vider la sélection. La sélection multiple s’arrête alors d’elle-même

Le bouton **Sélection multiple** de la barre de navigation marche toujours. Elle reste alors active jusqu’à **Terminé**, un simple clic bascule un son, et tu peux tracer un **rectangle** sur l’espace vide du board.

### Modifier plusieurs sons à la fois

**Clic droit sur l’un des sons sélectionnés.** Le menu montre combien de sons sont sélectionnés, et ton choix vaut pour tous : volume, boucle, onglets, tags, groupe, couleurs, image de fond et suppression. Un tiret à la place de la coche veut dire que seuls certains ont cet onglet ou ce tag.

**Renommer** ouvre une seule fenêtre pour tous :

- **Un par un** : un champ par son, **Entrée** passe au suivant
- **Numérotés** : un nom, numéroté dans l’ordre du board, par exemple « Tambour 1 », « Tambour 2 », « Tambour 3 »

Chaque modification s’annule en une seule étape. Un clic droit sur un son hors de la sélection ne modifie que celui-ci.

La barre groupée affiche le compte, plus **Couleur**, **Déplacer vers l’onglet…**, **Déplacer vers un groupe…**, **Supprimer** et **Terminé**.

En sélection multiple, chaque bouton montre une **puce d’ID de 8 caractères**. Clic droit sur la puce pour la copier, tant que le son ne fait pas partie de plusieurs sons sélectionnés.

## Volume par son

Clic droit → **Volume**. Glisse le curseur de 0 % à 100 %. **Double-clic** le remet à 100 %.

Ça se cumule avec le volume de sortie principal dans les Paramètres.

## Raccourcis et IDs de son

Chaque son a un ID de 8 caractères. Copie-le depuis le menu contextuel du bouton (**Copier l’ID**) ou la puce d’ID de la sélection multiple.

Ouvre **Paramètres → Commandes → Déclencheurs de sons** pour lier une touche à un ID de son. Les raccourcis globaux sont optionnels. **Assigner un raccourci** dans le menu contextuel y saute avec l’ID déjà rempli.

Le même ID est ce que [Bitfocus Companion](/docs/remote-control) utilise pour déclencher un clip.

## Images de fond et couleurs

Clic droit sur un son pour régler des couleurs par bouton ou une image de fond. C’est séparé du [Theme Creator](/docs/theme-editor), qui habille tout le board.

Le sélecteur est une boîte **Image de fond** (PNG, JPEG, GIF, WebP) :

- **Fichiers locaux** — ajouter des dossiers, choisir un fichier, chercher par nom, prévisualiser la grille, retirer un dossier de la bibliothèque
- **GifSnap** — chercher des GIF en ligne sans clé API. La première visite demande d’accepter les requêtes GifSnap ; les résultats sont mis en cache pour limiter le trafic. Voir [GifSnap](https://gifsnap.com).
- **KLIPY** — chercher des GIF en ligne. Mets ta propre clé API dans **Paramètres → Général → Intégrations**. La clé n’est pas stockée dans les fichiers projet.

Après le choix, recadre et décale l’image sur le bouton.

## Supprimer les doublons

Le même fichier sur deux boutons prend deux fois la place. **Fichier → Rechercher les sons en double** compare le contenu de tous les fichiers audio, pas leurs noms.

1. Pour chaque groupe de fichiers identiques, choisis le bouton à garder.
2. Appuie sur **Fusionner**. Le bouton apparaît alors dans tous les onglets et groupes des autres, avec leurs tags et raccourcis.

Dans un [projet dossier](/docs/folder-projects), les fichiers en trop vont dans le dossier `.trash` et des liens les remplacent. Dans les autres projets, tes fichiers ne bougent pas. **Annuler** remet tout en place.

![La fenêtre montre deux paires de fichiers identiques et le bouton qui est gardé](/docs/duplicates.webp)
