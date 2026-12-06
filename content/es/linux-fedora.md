---
title: Fedora
description: Usa SoundNinja en Fedora con la AppImage.
order: 2.3
parent: installation
---

# Instalación en Fedora

Aún no hay RPM. En Fedora, SoundNinja funciona como AppImage: un solo archivo, sin instalación. Sirve en Workstation y en los escritorios Atomic como Silverblue y Kinoite.

## Requisitos

- Una versión actual de Fedora
- PipeWire o PulseAudio para el sonido
- CPU: x86_64 o ARM64 (`aarch64`)

## Instalar

1. Descarga la AppImage para tu CPU desde la [página de descargas](/download?os=linux&distro=fedora).
2. Hazla ejecutable e iníciala:

   ```bash
   cd ~/Downloads
   chmod +x soundninja-linux-*.AppImage
   ./soundninja-linux-*.AppImage
   ```

3. Mueve el archivo a un lugar fijo, por ejemplo `~/Applications`. La AppImage es la app.

## Añadirla al menú de aplicaciones

Una AppImage no crea un lanzador por sí sola. [Gear Lever](https://flathub.org/apps/it.mijorus.gearlever), en Flathub, añade uno y guarda tus AppImages en una sola carpeta.

## Actualizar

Descarga la AppImage nueva y sustituye el archivo anterior.

## Desinstalar

Borra la AppImage. Tus ajustes quedan en `~/.local/share/com.soundninja.dev`. Borra también esa carpeta para eliminarlo todo.

## Solución de problemas

- **Error de FUSE al iniciar:** añade `--appimage-extract-and-run` al comando. Así la app se descomprime en una carpeta temporal en lugar de montarse.
- **La ventana se queda en blanco:** primero actualiza a la última versión. Si sigue pasando, pon `WEBKIT_DISABLE_DMABUF_RENDERER=1` delante del comando de inicio y [avísanos](https://github.com/marcus-universe/SoundNinja/issues).

Para arreglar el error de FUSE de forma definitiva, instala la biblioteca FUSE 2:

```bash
sudo dnf install fuse-libs
```

Aún no se han probado todas las distros. ¿Algo falla? [Abre una issue](https://github.com/marcus-universe/SoundNinja/issues).
