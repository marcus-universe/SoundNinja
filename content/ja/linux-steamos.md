---
title: SteamOS
description: AppImageでSteam DeckなどのSteamOSデバイスでSoundNinjaを使う。
order: 2.5
parent: installation
---

# SteamOSにインストール

SteamOSはシステムパーティションが読み取り専用で、`pacman`で入れたパッケージはシステムアップデートで消えます。AppImageを使ってください。ホームフォルダに置かれ、アップデート後も残ります。

## 必要な環境

- Steam Deck（x86_64）、またはSteam FrameなどのARMデバイス（ARM64）
- インストールにはデスクトップモードを使用

## インストール

1. 電源ボタンを長押しして、**デスクトップに切り替え**を選びます。
2. [ダウンロードページ](/download?os=linux&distro=steamos)からAppImageをダウンロードします。Steam Deckはx86_64、Steam FrameはARM64です。
3. 実行権限を付けます。Dolphinではファイルを右クリックし、**プロパティ → パーミッション → 実行可能**を選びます。Konsoleでは次のとおりです:

   ```bash
   chmod +x ~/Downloads/soundninja-linux-*.AppImage
   ```

4. ファイルをダブルクリックしてSoundNinjaを起動します。

## ゲームモードで使う

先にAppImageを`~/Applications`などの決まったフォルダに移動してください。Steamはパスを保存します。

1. デスクトップモードでSteamを開き、**ゲーム → 非Steamゲームをマイライブラリに追加**を選びます。
2. **参照**をクリックしてAppImageを選び、確定します。
3. ゲームモードに戻ると、SoundNinjaは**ライブラリ → 非Steam**にあります。

## アップデート

新しいAppImageをダウンロードして、古いファイルと置き換えます。Steamのショートカットが使えるよう、ファイル名は変えないでください。

## アンインストール

AppImageを削除し、Steamライブラリからショートカットを削除します。 設定は`~/.local/share/com.soundninja.dev`に残ります。完全に削除するには、このフォルダも削除してください。

## トラブルシューティング

- **起動時にFUSEエラーが出る:** コマンドに`--appimage-extract-and-run`を付けます。マウントせずに一時フォルダへ展開して起動します。
- **ウィンドウが真っ白のまま:** まず最新リリースに更新してください。それでも直らない場合は、起動コマンドの前に`WEBKIT_DISABLE_DMABUF_RENDERER=1`を付けて起動し、[お知らせください](https://github.com/marcus-universe/SoundNinja/issues)。

すべてのディストリでテスト済みではありません。問題を見つけたら[Issueを作成](https://github.com/marcus-universe/SoundNinja/issues)してください。
