---
title: Contrôle à distance
description: "Déclencher SoundNinja depuis un téléphone, Bitfocus Companion ou ton propre script sur le réseau local."
order: 7
---

# Contrôle à distance

SoundNinja peut écouter sur ton réseau local pour que Bitfocus Companion (ou n’importe quel client HTTP/WebSocket) joue et arrête des sons.

## Activer le serveur distant

1. Ouvre **Paramètres → Contrôle à distance**.
2. Active le serveur distant. Le port par défaut est **7331**.
3. Optionnel : définis un token. Les clients doivent l’envoyer comme Bearer token ou `?token=`.
4. Copie l’URL `http://IP:PORT`, ou copie l’IP système depuis **Paramètres → À propos**.

Windows peut afficher une invite pare-feu la première fois que le serveur démarre. Autorise l’accès au réseau privé.

![Les paramètres du contrôle à distance : port, jeton et adresse](/docs/remote.webp)

## Téléphone ou tablette

Le contrôle web affiche ton board dans un navigateur du même réseau. Il n’y a rien à installer.

1. Ouvre **Paramètres → Contrôle à distance** et active **Activer le contrôle web**.
2. Scanne le QR code, ou ouvre le lien sur l’autre appareil.

Toute personne du réseau qui a le lien peut piloter le soundboard. Un nouveau code d’accès bloque les anciens liens.

## Bitfocus Companion

1. Installe [Bitfocus Companion](https://bitfocus.io/companion).
2. Télécharge le module Companion depuis la [page de téléchargement](/download#companion). Il a sa propre version, distincte de l’app, et il n’y a pas encore de paquet Companion Store.
3. Dans Companion : **Modules → Load module package** et choisis le `.tgz`.
4. Ajoute une connexion **Sound Ninja**. Colle l’IP du PC, le port, et le token si tu en as défini un.

## Boutons

Les presets listent tous les sons par onglet et par groupe. Glisses-en un sur une page. Le bouton montre le nom du son, prend sa couleur et devient vert pendant la lecture.

Renomme, recolore, ajoute ou supprime des sons dans SoundNinja, et Companion suit tout seul. Plus besoin de désactiver puis réactiver la connexion. Il faut la version 1.1.0 du module ; les couleurs et les groupes demandent aussi SoundNinja 0.9.0.

Les boutons de la version 1.0.0 du module ont un texte fixe. Glisse encore une fois leur preset sur la page, ou saisis la variable du son comme texte.

## Actions

- **Trigger Sound** — choisis dans le menu déroulant live, ou tape un ID de son de 8 caractères (les variables Companion marchent)
- **Stop Sound** — arrête un son en lecture par ID
- **Stop All** — arrête tous les sons en lecture

Copie un ID de son dans SoundNinja depuis le menu contextuel du bouton ou la puce d’ID de la sélection multiple.

## Feedbacks et variables

- **Sound Playing** — vrai tant que cet ID de son est actif (utilise-le pour la couleur du bouton)
- **Sound Colors** — le bouton prend la couleur que le son a dans SoundNinja
- `$(soundninja:connected)` — `true` / `false`
- `$(soundninja:playing_count)` — combien de sons jouent
- `$(soundninja:last_triggered)` — dernier ID de son déclenché
- `$(soundninja:sound_ID)` — nom du son qui a cet ID, par exemple `$(soundninja:sound_a1b2c3d4)`

## API HTTP (avancé)

Chemin de base : `/api/v1`

- `GET /info` — nom de l’app, version, protocole, si un token est requis
- `GET /sounds` — liste des sons (id, name, tabs, active, color)
- `GET /state` — sons, IDs actuellement en lecture, et les onglets avec leurs groupes
- `POST /trigger` avec `{ "id" }` — jouer un son
- `GET /trigger/:id` — jouer (facile à tester dans un navigateur)
- `POST /stop` avec `{ "id" }` optionnel — arrêter un son ou tous
- `GET /ws` — état en direct ; envoyer des commandes trigger/stop en entrée
