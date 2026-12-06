---
title: NixOS
description: 用 appimage-run 在 NixOS 上运行 SoundNinja。
order: 2.4
parent: installation
---

# 在 NixOS 上安装

目前还没有 Nix 软件包或 flake。NixOS 没有全局库路径，无法直接启动 AppImage，请改用 `appimage-run` 运行。

## 系统要求

- 使用当前 `nixpkgs` 频道的 NixOS
- 用于出声的 PipeWire 或 PulseAudio
- CPU：x86_64 或 ARM64（`aarch64`）

## 试用

1. 从[下载页面](/download?os=linux&distro=nixos)下载适合你 CPU 的 AppImage。
2. 通过 `appimage-run` 启动：

   ```bash
   cd ~/Downloads
   nix-shell -p appimage-run --run "appimage-run ./soundninja-linux-*.AppImage"
   ```

## 长期配置

把下面的内容加入 `configuration.nix`（NixOS 24.05 或更高版本），然后运行 `sudo nixos-rebuild switch`：

```nix
programs.appimage = {
  enable = true;
  binfmt = true;
};
```

之后，AppImage 就能像在其他发行版上一样启动：

```bash
cd ~/Downloads
chmod +x soundninja-linux-*.AppImage
./soundninja-linux-*.AppImage
```

## 更新

下载新的 AppImage，替换旧文件。

## 卸载

删除 AppImage。 你的设置保留在 `~/.local/share/com.soundninja.dev`。想彻底清除，请一并删除该文件夹。

## 故障排除

- **窗口一直是白屏：** 先更新到最新版本。如果仍然出现，在启动命令前加上 `WEBKIT_DISABLE_DMABUF_RENDERER=1`，并[告诉我们](https://github.com/marcus-universe/SoundNinja/issues)。
- **启动时缺少某个库：** 把它加入 AppImage 环境，例如：

```nix
programs.appimage.package = pkgs.appimage-run.override {
  extraPkgs = pkgs: [ pkgs.libpulseaudio ];
};
```

并非所有发行版都已测试。发现问题？[提交 issue](https://github.com/marcus-universe/SoundNinja/issues)。
