---
title: Ubuntu / Debian
description: 用 .deb 软件包在 Ubuntu、Debian 及其衍生版上安装 SoundNinja。
order: 2.1
parent: installation
---

# 在 Ubuntu / Debian 上安装

SoundNinja 为 Ubuntu、Debian 以及基于它们的发行版（如 Linux Mint 和 Pop!_OS）提供 `.deb` 软件包。

## 系统要求

- Ubuntu 22.04 或更高版本，Debian 12 或更高版本。应用需要 WebKitGTK 4.1，更早的版本没有提供。
- 用于出声的 PipeWire 或 PulseAudio
- CPU：x86_64（`amd64`）、ARM64（`arm64`）或 ARMv7（`armhf`）。运行 `uname -m` 可以查看。

## 安装

1. 从[下载页面](/download?os=linux&distro=ubuntu)下载适合你 CPU 的 `.deb`。
2. 用 `apt` 安装。它会一并装好 `libwebkit2gtk-4.1-0` 和 `libgtk-3-0`：

   ```bash
   cd ~/Downloads
   sudo apt install ./soundninja-linux-*.deb
   ```

3. 从应用菜单启动 **Sound Ninja**，或在终端运行 `soundninja`。

## 更新

下载新的 `.deb`，运行同样的 `apt install` 命令。它会替换已安装的版本，并保留你的设置。

## 卸载

```bash
sudo apt remove sound-ninja
```

你的设置保留在 `~/.local/share/com.soundninja.dev`。想彻底清除，请一并删除该文件夹。

## 故障排除

- **`apt` 找不到 `libwebkit2gtk-4.1-0`：** 你的系统版本太旧。请升级到 Ubuntu 22.04 / Debian 12 或更高版本。
- **没有声音：** 确认 PipeWire 或 PulseAudio 正在运行，然后在 SoundNinja 设置中选择输出设备。
- **窗口一直是白屏：** 先更新到最新版本。如果仍然出现，在启动命令前加上 `WEBKIT_DISABLE_DMABUF_RENDERER=1`，并[告诉我们](https://github.com/marcus-universe/SoundNinja/issues)。

并非所有发行版都已测试。发现问题？[提交 issue](https://github.com/marcus-universe/SoundNinja/issues)。
