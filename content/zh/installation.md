---
title: 安装
description: 在 Windows、macOS 或 Linux 上安装 SoundNinja。
order: 2
---

# 安装

从[下载页](/download)或 [GitHub Releases](https://github.com/marcus-universe/SoundNinja/releases/latest) 获取构建。SoundNinja 处于早期开发，请将构建视为测试版。

## Windows

- 适用于 64 位 Windows 10 或更高版本的**安装程序 (.exe)**
- 安装程序使用深色主题。在安装过程中选择语言，SoundNinja 下次启动时会沿用。
- 如果出现 SmartScreen，选择**更多信息 → 仍要运行**。

运行安装程序，然后从开始菜单启动 SoundNinja。

## macOS

- 适用于 macOS 10.15 或更高版本的 **.dmg**，按芯片各有一个：Apple Silicon（M 系列）或 Intel
- 如果 macOS 阻止首次启动，打开**系统设置 → 隐私与安全性**，选择**仍要打开**。

打开磁盘映像，把 Sound Ninja 拖到“应用程序”。

## Linux

选择适合你发行版的指南：

- [Ubuntu / Debian](/docs/linux-ubuntu) — `.deb` 软件包
- [Arch Linux](/docs/linux-arch) — 预编译 `pacman` 软件包
- [Fedora](/docs/linux-fedora) — AppImage
- [NixOS](/docs/linux-nixos) — 通过 `appimage-run` 运行 AppImage
- [SteamOS](/docs/linux-steamos) — 适用于 Steam Deck 和 Steam Frame 的 AppImage

其他发行版请使用 **AppImage**。提供 x86_64 和 ARM64 构建，`.deb` 还提供 ARMv7。SoundNinja 需要 PipeWire 或 PulseAudio 才能出声。

## 更新

在应用中打开 **帮助 → 检查更新**。也可以在设置中让 SoundNinja 启动时检查。

## 从源码构建

需要自定义构建？克隆[仓库](https://github.com/marcus-universe/SoundNinja)，安装 [Tauri 前置条件](https://v2.tauri.app/start/prerequisites/)，然后：

```bash
bun install
bun run tauri:serve
```

`npm`、`pnpm` 或 `deno` 也可以。生产构建：`bun run tauri:build`。

**仅限 Windows：** 每个 Windows 编译都通过 [Steinberg ASIO SDK](https://www.steinberg.net/asiosdk) 包含 ASIO。先运行一次 `bun run setup:asio`（SDK 不在 git 中）。Linux / macOS 使用 PipeWire / Core Audio — 跳过该步骤。详情：[build-from-source.md](https://github.com/marcus-universe/SoundNinja/blob/main/docs/build-from-source.md)。
