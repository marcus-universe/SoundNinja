---
title: Fedora
description: 用 AppImage 在 Fedora 上运行 SoundNinja。
order: 2.3
parent: installation
---

# 在 Fedora 上安装

目前还没有 RPM。在 Fedora 上，SoundNinja 以 AppImage 运行：只有一个文件，无需安装。Workstation 以及 Silverblue、Kinoite 等 Atomic 桌面都可以使用。

## 系统要求

- 当前受支持的 Fedora 版本
- 用于出声的 PipeWire 或 PulseAudio
- CPU：x86_64 或 ARM64（`aarch64`）

## 安装

1. 从[下载页面](/download?os=linux&distro=fedora)下载适合你 CPU 的 AppImage。
2. 赋予执行权限并启动：

   ```bash
   cd ~/Downloads
   chmod +x soundninja-linux-*.AppImage
   ./soundninja-linux-*.AppImage
   ```

3. 把文件移到固定的位置，例如 `~/Applications`。AppImage 本身就是应用。

## 添加到应用菜单

AppImage 不会自己创建启动器。Flathub 上的 [Gear Lever](https://flathub.org/apps/it.mijorus.gearlever) 可以添加启动器，并把你的 AppImage 集中放在一个文件夹里。

## 更新

下载新的 AppImage，替换旧文件。

## 卸载

删除 AppImage。 你的设置保留在 `~/.local/share/com.soundninja.dev`。想彻底清除，请一并删除该文件夹。

## 故障排除

- **启动时提示 FUSE 错误：** 在命令后加上 `--appimage-extract-and-run`。它会把应用解压到临时文件夹，而不是挂载。
- **窗口一直是白屏：** 先更新到最新版本。如果仍然出现，在启动命令前加上 `WEBKIT_DISABLE_DMABUF_RENDERER=1`，并[告诉我们](https://github.com/marcus-universe/SoundNinja/issues)。

要彻底解决 FUSE 错误，请安装 FUSE 2 库：

```bash
sudo dnf install fuse-libs
```

并非所有发行版都已测试。发现问题？[提交 issue](https://github.com/marcus-universe/SoundNinja/issues)。
