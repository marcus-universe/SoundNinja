---
title: Instalación
description: Instala SoundNinja en Windows, macOS o Linux.
order: 2
---

# Instalación

Consigue una build en la [página de descarga](/download) o en [GitHub Releases](https://github.com/marcus-universe/SoundNinja/releases/latest). SoundNinja está en desarrollo temprano, así que trata las builds como beta.

## Windows

- **Instalador (.exe)** para Windows 10 de 64 bits o posterior
- El instalador usa un tema oscuro. Elige un idioma durante la instalación — SoundNinja lo recuerda en el siguiente inicio.
- Si aparece SmartScreen, elige **Más información → Ejecutar de todas formas**.

Ejecuta el instalador y abre SoundNinja desde el menú Inicio.

## macOS

- **.dmg** para macOS 10.15 o posterior, uno por chip: Apple Silicon (serie M) o Intel
- Si macOS bloquea el primer inicio, abre **Ajustes del Sistema → Privacidad y seguridad** y elige **Abrir igualmente**.

Abre la imagen de disco y arrastra Sound Ninja a Aplicaciones.

## Linux

Elige la guía de tu distribución:

- [Ubuntu / Debian](/docs/linux-ubuntu) — paquete `.deb`
- [Arch Linux](/docs/linux-arch) — paquete `pacman` precompilado
- [Fedora](/docs/linux-fedora) — AppImage
- [NixOS](/docs/linux-nixos) — AppImage mediante `appimage-run`
- [SteamOS](/docs/linux-steamos) — AppImage para Steam Deck y Steam Frame

Para cualquier otra distro, usa la **AppImage**. Hay builds para x86_64 y ARM64, y el `.deb` también para ARMv7. SoundNinja necesita PipeWire o PulseAudio para el sonido.

## Actualizaciones

En la app, abre **Ayuda → Buscar actualizaciones**. También puedes dejar que SoundNinja compruebe al arrancar en Ajustes.

## Compilar desde el código

¿Necesitas una build personalizada? Clona [el repo](https://github.com/marcus-universe/SoundNinja), instala los [requisitos de Tauri](https://v2.tauri.app/start/prerequisites/) y luego:

```bash
bun install
bun run tauri:serve
```

`npm`, `pnpm` o `deno` también sirven. Build de producción: `bun run tauri:build`.

**Solo Windows:** cada compile de Windows incluye ASIO con el [Steinberg ASIO SDK](https://www.steinberg.net/asiosdk). Ejecuta `bun run setup:asio` una vez (el SDK no está en git). Linux y macOS usan PipeWire / Core Audio — omite ese paso. Detalles: [build-from-source.md](https://github.com/marcus-universe/SoundNinja/blob/main/docs/build-from-source.md).
