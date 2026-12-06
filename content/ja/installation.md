---
title: インストール
description: Windows、macOS、LinuxにSoundNinjaをインストール。
order: 2
---

# インストール

[ダウンロードページ](/download)または[GitHub Releases](https://github.com/marcus-universe/SoundNinja/releases/latest)からビルドを入手してください。SoundNinjaは初期開発中なので、ビルドはベータとして扱ってください。

## Windows

64ビット版Windows 10以降向けのインストーラー (.exe)。[Windowsガイド](/docs/windows)をご覧ください。

## macOS

macOS 10.15以降向けの.dmg。チップ別に用意: Apple SiliconまたはIntel。[macOSガイド](/docs/macos)をご覧ください。

## Linux

お使いのディストリビューションのガイドを選んでください:

- [Ubuntu / Debian](/docs/linux-ubuntu) — `.deb`パッケージ
- [Arch Linux](/docs/linux-arch) — ビルド済み`pacman`パッケージ
- [Fedora](/docs/linux-fedora) — AppImage
- [NixOS](/docs/linux-nixos) — `appimage-run`経由のAppImage
- [SteamOS](/docs/linux-steamos) — Steam Deck・Steam Frame向けAppImage

その他のディストリでは**AppImage**を使ってください。x86_64とARM64向けのビルドがあり、`.deb`はARMv7向けもあります。SoundNinjaの音声にはPipeWireまたはPulseAudioが必要です。

## アップデート

アプリ内で **ヘルプ → アップデートを確認** を開きます。設定で起動時にSoundNinjaが確認するようにもできます。

## ソースからビルド

カスタムビルドが必要なら、[リポジトリ](https://github.com/marcus-universe/SoundNinja)をクローンし、[Tauriの前提条件](https://v2.tauri.app/start/prerequisites/)を入れたうえで：

```bash
bun install
bun run tauri:serve
```

`npm`、`pnpm`、`deno`でも動きます。本番ビルド：`bun run tauri:build`。

**Windowsのみ:** Windowsビルドはすべて [Steinberg ASIO SDK](https://www.steinberg.net/asiosdk) 経由でASIOを含めます。一度 `bun run setup:asio` を実行（SDKはgitに含まれません）。Linux / macOSは PipeWire / Core Audio — この手順は不要。詳細: [build-from-source.md](https://github.com/marcus-universe/SoundNinja/blob/main/docs/build-from-source.md)。
