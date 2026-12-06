---
title: Fedora
description: AppImageでFedoraでSoundNinjaを使う。
order: 2.3
parent: installation
---

# Fedoraにインストール

RPMはまだありません。FedoraではSoundNinjaをAppImageとして実行します。ファイルは1つで、インストールは不要です。Workstationでも、SilverblueやKinoiteなどのAtomicデスクトップでも動きます。

## 必要な環境

- 現行のFedoraリリース
- 音声用のPipeWireまたはPulseAudio
- CPU: x86_64またはARM64（`aarch64`）

## インストール

1. [ダウンロードページ](/download?os=linux&distro=fedora)から、お使いのCPU用のAppImageをダウンロードします。
2. 実行権限を付けて起動します:

   ```bash
   cd ~/Downloads
   chmod +x soundninja-linux-*.AppImage
   ./soundninja-linux-*.AppImage
   ```

3. ファイルを`~/Applications`などの決まった場所に移動します。AppImageそのものがアプリです。

## アプリメニューに追加

AppImageは自分ではランチャーを作りません。Flathubの[Gear Lever](https://flathub.org/apps/it.mijorus.gearlever)を使うと、ランチャーが追加され、AppImageを1つのフォルダにまとめられます。

## アップデート

新しいAppImageをダウンロードして、古いファイルと置き換えます。

## アンインストール

AppImageを削除します。 設定は`~/.local/share/com.soundninja.dev`に残ります。完全に削除するには、このフォルダも削除してください。

## トラブルシューティング

- **起動時にFUSEエラーが出る:** コマンドに`--appimage-extract-and-run`を付けます。マウントせずに一時フォルダへ展開して起動します。
- **ウィンドウが真っ白のまま:** まず最新リリースに更新してください。それでも直らない場合は、起動コマンドの前に`WEBKIT_DISABLE_DMABUF_RENDERER=1`を付けて起動し、[お知らせください](https://github.com/marcus-universe/SoundNinja/issues)。

FUSEエラーを根本的に直すには、FUSE 2ライブラリをインストールします:

```bash
sudo dnf install fuse-libs
```

すべてのディストリでテスト済みではありません。問題を見つけたら[Issueを作成](https://github.com/marcus-universe/SoundNinja/issues)してください。
