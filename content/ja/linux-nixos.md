---
title: NixOS
description: appimage-runでNixOSでSoundNinjaを使う。
order: 2.4
parent: installation
---

# NixOSにインストール

Nixパッケージやflakeはまだありません。NixOSにはグローバルなライブラリパスがないため、AppImageを直接起動できません。代わりに`appimage-run`経由で実行します。

## 必要な環境

- 現行の`nixpkgs`チャンネルを使うNixOS
- 音声用のPipeWireまたはPulseAudio
- CPU: x86_64またはARM64（`aarch64`）

## 試す

1. [ダウンロードページ](/download?os=linux&distro=nixos)から、お使いのCPU用のAppImageをダウンロードします。
2. `appimage-run`経由で起動します:

   ```bash
   cd ~/Downloads
   nix-shell -p appimage-run --run "appimage-run ./soundninja-linux-*.AppImage"
   ```

## 恒久的に設定する

次の内容を`configuration.nix`に追加し（NixOS 24.05以降）、`sudo nixos-rebuild switch`を実行します:

```nix
programs.appimage = {
  enable = true;
  binfmt = true;
};
```

以降は、ほかのディストリと同じようにAppImageを起動できます:

```bash
cd ~/Downloads
chmod +x soundninja-linux-*.AppImage
./soundninja-linux-*.AppImage
```

## アップデート

新しいAppImageをダウンロードして、古いファイルと置き換えます。

## アンインストール

AppImageを削除します。 設定は`~/.local/share/com.soundninja.dev`に残ります。完全に削除するには、このフォルダも削除してください。

## トラブルシューティング

- **ウィンドウが真っ白のまま:** まず最新リリースに更新してください。それでも直らない場合は、起動コマンドの前に`WEBKIT_DISABLE_DMABUF_RENDERER=1`を付けて起動し、[お知らせください](https://github.com/marcus-universe/SoundNinja/issues)。
- **起動時にライブラリが見つからない:** AppImage環境に追加します。例:

```nix
programs.appimage.package = pkgs.appimage-run.override {
  extraPkgs = pkgs: [ pkgs.libpulseaudio ];
};
```

すべてのディストリでテスト済みではありません。問題を見つけたら[Issueを作成](https://github.com/marcus-universe/SoundNinja/issues)してください。
