---
title: SteamOS
description: Usa SoundNinja en una Steam Deck u otro dispositivo con SteamOS con la AppImage.
order: 2.5
parent: installation
---

# Instalación en SteamOS

SteamOS mantiene la partición del sistema en solo lectura, y las actualizaciones del sistema eliminan los paquetes instalados con `pacman`. Usa la AppImage: vive en tu carpeta personal y sobrevive a las actualizaciones.

## Requisitos

- Steam Deck (x86_64) o un dispositivo ARM como Steam Frame (ARM64)
- El modo Escritorio para la instalación

## Instalar

1. Mantén pulsado el botón de encendido y elige **Cambiar a escritorio**.
2. Descarga la AppImage desde la [página de descargas](/download?os=linux&distro=steamos): x86_64 para Steam Deck, ARM64 para Steam Frame.
3. Hazla ejecutable. En Dolphin: clic derecho en el archivo y luego **Propiedades → Permisos → Es ejecutable**. O en Konsole:

   ```bash
   chmod +x ~/Downloads/soundninja-linux-*.AppImage
   ```

4. Haz doble clic en el archivo para iniciar SoundNinja.

## Usarla en el modo Juego

Mueve antes la AppImage a una carpeta fija como `~/Applications`. Steam guarda la ruta.

1. En el modo Escritorio, abre Steam y elige **Juegos → Añadir un juego que no es de Steam a mi biblioteca**.
2. Pulsa **Examinar**, elige la AppImage y confirma.
3. De vuelta en el modo Juego, SoundNinja está en **Biblioteca → No Steam**.

## Actualizar

Descarga la AppImage nueva y sustituye el archivo anterior. Mantén el nombre del archivo para que el acceso directo de Steam siga funcionando.

## Desinstalar

Borra la AppImage y quita el acceso directo de tu biblioteca de Steam. Tus ajustes quedan en `~/.local/share/com.soundninja.dev`. Borra también esa carpeta para eliminarlo todo.

## Solución de problemas

- **Error de FUSE al iniciar:** añade `--appimage-extract-and-run` al comando. Así la app se descomprime en una carpeta temporal en lugar de montarse.
- **La ventana se queda en blanco:** primero actualiza a la última versión. Si sigue pasando, pon `WEBKIT_DISABLE_DMABUF_RENDERER=1` delante del comando de inicio y [avísanos](https://github.com/marcus-universe/SoundNinja/issues).

Aún no se han probado todas las distros. ¿Algo falla? [Abre una issue](https://github.com/marcus-universe/SoundNinja/issues).
