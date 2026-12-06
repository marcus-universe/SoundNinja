---
title: NixOS
description: Run SoundNinja on NixOS with appimage-run.
order: 2.4
parent: installation
---

# Install on NixOS

There is no Nix package or flake yet. NixOS cannot start an AppImage directly, because it has no global library paths. Run it through `appimage-run` instead.

## Requirements

- NixOS with a current `nixpkgs` channel
- PipeWire or PulseAudio for sound
- CPU: x86_64 or ARM64 (`aarch64`)

## Try it

1. Download the AppImage for your CPU from the [Download page](/download?os=linux&distro=nixos).
2. Start it through `appimage-run`:

   ```bash
   cd ~/Downloads
   nix-shell -p appimage-run --run "appimage-run ./soundninja-linux-*.AppImage"
   ```

## Set it up for good

Add this to your `configuration.nix` (NixOS 24.05 or newer), then run `sudo nixos-rebuild switch`:

```nix
programs.appimage = {
  enable = true;
  binfmt = true;
};
```

From then on, AppImages start like on any other distro:

```bash
cd ~/Downloads
chmod +x soundninja-linux-*.AppImage
./soundninja-linux-*.AppImage
```

## Update

Download the newer AppImage and replace the old file.

## Uninstall

Delete the AppImage. Your settings stay in `~/.local/share/com.soundninja.dev`. Delete that folder too for a clean removal.

## Troubleshooting

- **The window stays white:** update to the latest release first. If it still happens, put `WEBKIT_DISABLE_DMABUF_RENDERER=1` in front of the start command and [tell us](https://github.com/marcus-universe/SoundNinja/issues).
- **A library is missing at start:** add it to the AppImage environment, for example:

```nix
programs.appimage.package = pkgs.appimage-run.override {
  extraPkgs = pkgs: [ pkgs.libpulseaudio ];
};
```

Not every distro is tested yet. Found a problem? [Open an issue](https://github.com/marcus-universe/SoundNinja/issues).
