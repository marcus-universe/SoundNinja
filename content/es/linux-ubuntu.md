---
title: Ubuntu / Debian
description: Instala SoundNinja en Ubuntu, Debian y derivadas con el paquete .deb.
order: 2.1
parent: installation
---

# Instalación en Ubuntu / Debian

SoundNinja ofrece un paquete `.deb` para Ubuntu, Debian y las distros basadas en ellas, como Linux Mint y Pop!_OS.

## Requisitos

- Ubuntu 22.04 o posterior, Debian 12 o posterior. La app necesita WebKitGTK 4.1, que las versiones anteriores no incluyen.
- PipeWire o PulseAudio para el sonido
- CPU: x86_64 (`amd64`), ARM64 (`arm64`) o ARMv7 (`armhf`). `uname -m` te dice cuál tienes.

## Instalar

1. Descarga el `.deb` para tu CPU desde la [página de descargas](/download?os=linux&distro=ubuntu).
2. Instálalo con `apt`. Trae `libwebkit2gtk-4.1-0` y `libgtk-3-0` por ti:

   ```bash
   cd ~/Downloads
   sudo apt install ./soundninja-linux-*.deb
   ```

3. Abre **Sound Ninja** desde el menú de aplicaciones o ejecuta `soundninja` en una terminal.

## Actualizar

Descarga el `.deb` nuevo y ejecuta el mismo comando `apt install`. Sustituye la versión instalada y conserva tus ajustes.

## Desinstalar

```bash
sudo apt remove sound-ninja
```

Tus ajustes quedan en `~/.local/share/com.soundninja.dev`. Borra también esa carpeta para eliminarlo todo.

## Solución de problemas

- **`apt` no encuentra `libwebkit2gtk-4.1-0`:** tu versión es demasiado antigua. Actualiza a Ubuntu 22.04 / Debian 12 o posterior.
- **No hay sonido:** comprueba que PipeWire o PulseAudio esté en marcha y elige el dispositivo de salida en los ajustes de SoundNinja.
- **La ventana se queda en blanco:** primero actualiza a la última versión. Si sigue pasando, pon `WEBKIT_DISABLE_DMABUF_RENDERER=1` delante del comando de inicio y [avísanos](https://github.com/marcus-universe/SoundNinja/issues).

Aún no se han probado todas las distros. ¿Algo falla? [Abre una issue](https://github.com/marcus-universe/SoundNinja/issues).
