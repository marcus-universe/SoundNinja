---
title: Instalación
description: Instala SoundNinja en Windows, macOS o Linux.
order: 2
---

# Instalación

Consigue una build en la [página de descarga](/download) o en [GitHub Releases](https://github.com/marcus-universe/SoundNinja/releases/latest). SoundNinja está en desarrollo temprano, así que trata las builds como beta.

## Windows

Un instalador (.exe) para Windows 10 de 64 bits o posterior. Consulta la [guía de Windows](/docs/windows).

## macOS

Un .dmg para macOS 10.15 o posterior, uno por chip: Apple Silicon o Intel. Consulta la [guía de macOS](/docs/macos).

## Linux

Elige la guía de tu distribución:

- [Ubuntu / Debian](/docs/linux-ubuntu) — paquete `.deb`
- [Arch Linux](/docs/linux-arch) — paquete `pacman` precompilado
- [Fedora](/docs/linux-fedora) — AppImage
- [NixOS](/docs/linux-nixos) — AppImage mediante `appimage-run`
- [SteamOS](/docs/linux-steamos) — AppImage para Steam Deck y Steam Frame

Para cualquier otra distro, usa la **AppImage**. Hay builds para x86_64 y ARM64, y el `.deb` también para ARMv7. SoundNinja necesita PipeWire o PulseAudio para el sonido.

Los scripts de instalación de estas guías preguntan al final si quieres los modelos de IA opcionales para separar stems y buscar por voz. Cada uno aparece con su tamaño y un enlace a su página en Hugging Face; pulsa Intro para no descargar ninguno. Puedes añadirlos o quitarlos más tarde en los ajustes. Para que vuelva a preguntar:

```bash
curl -fsSL https://soundninja.marcus-universe.com/install/models.sh | sh
```

## Actualizaciones

En la app, abre **Ayuda → Buscar actualizaciones**. También puedes dejar que SoundNinja compruebe al arrancar en Ajustes.

## Compilar desde el código

¿Necesitas una build personalizada? Clona [el repo](https://github.com/marcus-universe/SoundNinja), instala los [requisitos de Tauri](https://v2.tauri.app/start/prerequisites/) y luego:

```bash
npm ci
npm run tauri:serve
```

Build de producción: `npm run tauri:build`.

**Solo Windows:** cada compile de Windows incluye ASIO con el [Steinberg ASIO SDK](https://www.steinberg.net/asiosdk). Ejecuta `npm run setup:asio` una vez (el SDK no está en git). Linux y macOS usan PipeWire / Core Audio — omite ese paso. Detalles: [build-from-source.md](https://github.com/marcus-universe/SoundNinja/blob/main/docs/build-from-source.md).
