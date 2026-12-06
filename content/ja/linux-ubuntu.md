---
title: Ubuntu / Debian
description: .debパッケージでUbuntu、Debian、その派生ディストリにSoundNinjaをインストール。
order: 2.1
parent: installation
---

# Ubuntu / Debianにインストール

SoundNinjaは、Ubuntu、Debian、およびLinux MintやPop!_OSなどの派生ディストリ向けに`.deb`パッケージを提供しています。

## 必要な環境

- Ubuntu 22.04以降、Debian 12以降。アプリにはWebKitGTK 4.1が必要で、それより古いリリースには含まれていません。
- 音声用のPipeWireまたはPulseAudio
- CPU: x86_64（`amd64`）、ARM64（`arm64`）、ARMv7（`armhf`）。`uname -m`で確認できます。

## インストール

1. [ダウンロードページ](/download?os=linux&distro=ubuntu)から、お使いのCPU用の`.deb`をダウンロードします。
2. `apt`でインストールします。`libwebkit2gtk-4.1-0`と`libgtk-3-0`も一緒に入ります:

   ```bash
   cd ~/Downloads
   sudo apt install ./soundninja-linux-*.deb
   ```

3. アプリメニューから**Sound Ninja**を起動するか、ターミナルで`soundninja`を実行します。

## アップデート

新しい`.deb`をダウンロードして、同じ`apt install`コマンドを実行します。インストール済みのバージョンが置き換わり、設定はそのまま残ります。

## アンインストール

```bash
sudo apt remove sound-ninja
```

設定は`~/.local/share/com.soundninja.dev`に残ります。完全に削除するには、このフォルダも削除してください。

## トラブルシューティング

- **`apt`が`libwebkit2gtk-4.1-0`を見つけられない:** リリースが古すぎます。Ubuntu 22.04 / Debian 12以降にアップグレードしてください。
- **音が出ない:** PipeWireまたはPulseAudioが動作しているか確認し、SoundNinjaの設定で出力デバイスを選びます。
- **ウィンドウが真っ白のまま:** まず最新リリースに更新してください。それでも直らない場合は、起動コマンドの前に`WEBKIT_DISABLE_DMABUF_RENDERER=1`を付けて起動し、[お知らせください](https://github.com/marcus-universe/SoundNinja/issues)。

すべてのディストリでテスト済みではありません。問題を見つけたら[Issueを作成](https://github.com/marcus-universe/SoundNinja/issues)してください。
