---
title: NixOS
description: Usa SoundNinja en NixOS con appimage-run.
order: 2.4
parent: installation
---

# Instalación en NixOS

Aún no hay paquete Nix ni flake. NixOS no puede iniciar una AppImage directamente porque no tiene rutas globales de bibliotecas. Ejecútala con `appimage-run`.

## Requisitos

- NixOS con un canal `nixpkgs` actual
- PipeWire o PulseAudio para el sonido
- CPU: x86_64 o ARM64 (`aarch64`)

## Probar

1. Descarga la AppImage para tu CPU desde la [página de descargas](/download?os=linux&distro=nixos).
2. Iníciala con `appimage-run`:

   ```bash
   cd ~/Downloads
   nix-shell -p appimage-run --run "appimage-run ./soundninja-linux-*.AppImage"
   ```

## Configuración permanente

Añade esto a tu `configuration.nix` (NixOS 24.05 o posterior) y ejecuta `sudo nixos-rebuild switch`:

```nix
programs.appimage = {
  enable = true;
  binfmt = true;
};
```

A partir de ahí, las AppImages se inician como en cualquier otra distro:

```bash
cd ~/Downloads
chmod +x soundninja-linux-*.AppImage
./soundninja-linux-*.AppImage
```

## Actualizar

Descarga la AppImage nueva y sustituye el archivo anterior.

## Desinstalar

Borra la AppImage. Tus ajustes quedan en `~/.local/share/com.soundninja.dev`. Borra también esa carpeta para eliminarlo todo.

## Solución de problemas

- **La ventana se queda en blanco:** primero actualiza a la última versión. Si sigue pasando, pon `WEBKIT_DISABLE_DMABUF_RENDERER=1` delante del comando de inicio y [avísanos](https://github.com/marcus-universe/SoundNinja/issues).
- **Falta una biblioteca al iniciar:** añádela al entorno de AppImage, por ejemplo:

```nix
programs.appimage.package = pkgs.appimage-run.override {
  extraPkgs = pkgs: [ pkgs.libpulseaudio ];
};
```

Aún no se han probado todas las distros. ¿Algo falla? [Abre una issue](https://github.com/marcus-universe/SoundNinja/issues).
