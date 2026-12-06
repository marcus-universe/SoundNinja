---
title: Arch Linux
description: Instala SoundNinja en Arch Linux y derivadas con el paquete pacman precompilado.
order: 2.2
parent: installation
---

# Instalación en Arch Linux

Cada release de GitHub incluye paquetes `soundninja-bin` precompilados para `x86_64` y `aarch64`. Aún no están en aur.archlinux.org, así que `yay -S soundninja-bin` no los encontrará.

## Requisitos

- Arch Linux o una derivada como Manjaro o EndeavourOS
- PipeWire o PulseAudio para el sonido
- `pacman` instala las dependencias por ti: `webkit2gtk-4.1`, `gtk3`, `libayatana-appindicator`, `alsa-lib`, `libpipewire`, `libpulse`

## Instalar

1. Descarga el paquete para tu CPU desde la [página de descargas](/download?os=linux&distro=arch).
2. Instálalo con `pacman`:

   ```bash
   cd ~/Downloads
   sudo pacman -U ./soundninja-bin-*.pkg.tar.*
   ```

3. Abre **Sound Ninja** desde el menú de aplicaciones o ejecuta `soundninja` en una terminal.

## Instalar desde la terminal

Esto descarga el último paquete para tu CPU y lo instala de una vez:

```bash
arch=$(uname -m)   # x86_64 or aarch64
url=$(curl -fsSL https://api.github.com/repos/marcus-universe/SoundNinja/releases/latest \
  | grep -oE 'https://[^"]+/soundninja-bin-[^"]+-'"${arch}"'\.pkg\.tar\.(zst|xz)' | head -n1)
curl -fLO "$url"
sudo pacman -U ./soundninja-bin-*-"${arch}".pkg.tar.*
```

## Compilar con makepkg

Cada release incluye también el tarball de fuentes AUR `soundninja-aur-<version>.tar.gz` con el `PKGBUILD`. Descárgalo desde la página de la release y luego:

```bash
mkdir -p soundninja-bin && tar xf soundninja-aur-*.tar.gz -C soundninja-bin
cd soundninja-bin && makepkg -si
```

## Actualizar

Instala el paquete nuevo de la misma forma. `pacman -U` actualiza en el sitio y conserva tus ajustes.

## Desinstalar

```bash
sudo pacman -R soundninja-bin
```

Tus ajustes quedan en `~/.local/share/com.soundninja.dev`. Borra también esa carpeta para eliminarlo todo.

## Solución de problemas

- **La ventana se queda en blanco:** primero actualiza a la última versión. Si sigue pasando, pon `WEBKIT_DISABLE_DMABUF_RENDERER=1` delante del comando de inicio y [avísanos](https://github.com/marcus-universe/SoundNinja/issues).

Aún no se han probado todas las distros. ¿Algo falla? [Abre una issue](https://github.com/marcus-universe/SoundNinja/issues).
