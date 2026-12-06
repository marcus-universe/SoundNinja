---
title: Arch Linux
description: 用预编译的 pacman 软件包在 Arch Linux 及其衍生版上安装 SoundNinja。
order: 2.2
parent: installation
---

# 在 Arch Linux 上安装

每个 GitHub 版本都附带适用于 `x86_64` 和 `aarch64` 的预编译 `soundninja-bin` 软件包。它们还没有进入 aur.archlinux.org，所以 `yay -S soundninja-bin` 找不到。

## 系统要求

- Arch Linux，或 Manjaro、EndeavourOS 等衍生版
- 用于出声的 PipeWire 或 PulseAudio
- `pacman` 会替你装好依赖：`webkit2gtk-4.1`、`gtk3`、`libayatana-appindicator`、`alsa-lib`、`libpipewire`、`libpulse`

## 安装

1. 从[下载页面](/download?os=linux&distro=arch)下载适合你 CPU 的软件包。
2. 用 `pacman` 安装：

   ```bash
   cd ~/Downloads
   sudo pacman -U ./soundninja-bin-*.pkg.tar.*
   ```

3. 从应用菜单启动 **Sound Ninja**，或在终端运行 `soundninja`。

## 在终端中安装

下面的命令会获取适合你 CPU 的最新软件包并一次装好：

```bash
arch=$(uname -m)   # x86_64 or aarch64
url=$(curl -fsSL https://api.github.com/repos/marcus-universe/SoundNinja/releases/latest \
  | grep -oE 'https://[^"]+/soundninja-bin-[^"]+-'"${arch}"'\.pkg\.tar\.(zst|xz)' | head -n1)
curl -fLO "$url"
sudo pacman -U ./soundninja-bin-*-"${arch}".pkg.tar.*
```

## 用 makepkg 构建

每个版本还附带包含 `PKGBUILD` 的 AUR 源码包 `soundninja-aur-<version>.tar.gz`。从版本页面下载后运行：

```bash
mkdir -p soundninja-bin && tar xf soundninja-aur-*.tar.gz -C soundninja-bin
cd soundninja-bin && makepkg -si
```

## 更新

用同样的方式安装新的软件包。`pacman -U` 会原地升级，并保留你的设置。

## 卸载

```bash
sudo pacman -R soundninja-bin
```

你的设置保留在 `~/.local/share/com.soundninja.dev`。想彻底清除，请一并删除该文件夹。

## 故障排除

- **窗口一直是白屏：** 先更新到最新版本。如果仍然出现，在启动命令前加上 `WEBKIT_DISABLE_DMABUF_RENDERER=1`，并[告诉我们](https://github.com/marcus-universe/SoundNinja/issues)。

并非所有发行版都已测试。发现问题？[提交 issue](https://github.com/marcus-universe/SoundNinja/issues)。
