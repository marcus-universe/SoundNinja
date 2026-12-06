---
title: Arch Linux
description: ビルド済みpacmanパッケージでArch Linuxとその派生ディストリにSoundNinjaをインストール。
order: 2.2
parent: installation
---

# Arch Linuxにインストール

`x86_64`と`aarch64`向けのビルド済み`soundninja-bin`パッケージが、各GitHubリリースに含まれています。まだaur.archlinux.orgにはないため、`yay -S soundninja-bin`では見つかりません。

## 必要な環境

- Arch Linux、またはManjaroやEndeavourOSなどの派生ディストリ
- 音声用のPipeWireまたはPulseAudio
- 依存パッケージは`pacman`が入れてくれます: `webkit2gtk-4.1`、`gtk3`、`libayatana-appindicator`、`alsa-lib`、`libpipewire`、`libpulse`

## インストール

1. [ダウンロードページ](/download?os=linux&distro=arch)から、お使いのCPU用のパッケージをダウンロードします。
2. `pacman`でインストールします:

   ```bash
   cd ~/Downloads
   sudo pacman -U ./soundninja-bin-*.pkg.tar.*
   ```

3. アプリメニューから**Sound Ninja**を起動するか、ターミナルで`soundninja`を実行します。

## ターミナルからインストール

お使いのCPU用の最新パッケージを取得して、そのままインストールします:

```bash
arch=$(uname -m)   # x86_64 or aarch64
url=$(curl -fsSL https://api.github.com/repos/marcus-universe/SoundNinja/releases/latest \
  | grep -oE 'https://[^"]+/soundninja-bin-[^"]+-'"${arch}"'\.pkg\.tar\.(zst|xz)' | head -n1)
curl -fLO "$url"
sudo pacman -U ./soundninja-bin-*-"${arch}".pkg.tar.*
```

## makepkgでビルド

各リリースには、`PKGBUILD`を含むAURソースのtarball `soundninja-aur-<version>.tar.gz` も含まれています。リリースページからダウンロードして、次を実行します:

```bash
mkdir -p soundninja-bin && tar xf soundninja-aur-*.tar.gz -C soundninja-bin
cd soundninja-bin && makepkg -si
```

## アップデート

新しいパッケージを同じ方法でインストールします。`pacman -U`がそのまま更新し、設定は残ります。

## アンインストール

```bash
sudo pacman -R soundninja-bin
```

設定は`~/.local/share/com.soundninja.dev`に残ります。完全に削除するには、このフォルダも削除してください。

## トラブルシューティング

- **ウィンドウが真っ白のまま:** まず最新リリースに更新してください。それでも直らない場合は、起動コマンドの前に`WEBKIT_DISABLE_DMABUF_RENDERER=1`を付けて起動し、[お知らせください](https://github.com/marcus-universe/SoundNinja/issues)。

すべてのディストリでテスト済みではありません。問題を見つけたら[Issueを作成](https://github.com/marcus-universe/SoundNinja/issues)してください。
