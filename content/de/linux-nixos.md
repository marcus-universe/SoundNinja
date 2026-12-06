---
title: NixOS
description: SoundNinja unter NixOS mit appimage-run nutzen.
order: 2.4
parent: installation
---

# Installation unter NixOS

Ein Nix-Paket oder Flake gibt es noch nicht. NixOS kann ein AppImage nicht direkt starten, weil es keine globalen Bibliothekspfade hat. Starte es stattdessen über `appimage-run`.

## Voraussetzungen

- NixOS mit einem aktuellen `nixpkgs`-Channel
- PipeWire oder PulseAudio für den Ton
- CPU: x86_64 oder ARM64 (`aarch64`)

## Ausprobieren

1. Das AppImage für deine CPU von der [Download-Seite](/download?os=linux&distro=nixos) laden.
2. Über `appimage-run` starten:

   ```bash
   cd ~/Downloads
   nix-shell -p appimage-run --run "appimage-run ./soundninja-linux-*.AppImage"
   ```

## Dauerhaft einrichten

Das in deine `configuration.nix` eintragen (NixOS 24.05 oder neuer), dann `sudo nixos-rebuild switch` ausführen:

```nix
programs.appimage = {
  enable = true;
  binfmt = true;
};
```

Danach starten AppImages wie auf jeder anderen Distro:

```bash
cd ~/Downloads
chmod +x soundninja-linux-*.AppImage
./soundninja-linux-*.AppImage
```

## Aktualisieren

Das neuere AppImage laden und die alte Datei ersetzen.

## Deinstallieren

Das AppImage löschen. Deine Einstellungen bleiben in `~/.local/share/com.soundninja.dev`. Für eine saubere Entfernung auch diesen Ordner löschen.

## Fehlerbehebung

- **Das Fenster bleibt weiß:** zuerst auf die neueste Version aktualisieren. Passiert es weiterhin, `WEBKIT_DISABLE_DMABUF_RENDERER=1` vor den Startbefehl setzen und [uns Bescheid geben](https://github.com/marcus-universe/SoundNinja/issues).
- **Beim Start fehlt eine Bibliothek:** sie zur AppImage-Umgebung hinzufügen, zum Beispiel:

```nix
programs.appimage.package = pkgs.appimage-run.override {
  extraPkgs = pkgs: [ pkgs.libpulseaudio ];
};
```

Noch ist nicht jede Distro getestet. Problem gefunden? [Issue öffnen](https://github.com/marcus-universe/SoundNinja/issues).
