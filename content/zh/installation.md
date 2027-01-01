---
title: 安装
description: 在 Windows、macOS 或 Linux 上安装 SoundNinja。
order: 2
---

# 安装

从[下载页](/download)或 [GitHub Releases](https://github.com/marcus-universe/SoundNinja/releases/latest) 获取构建。SoundNinja 处于早期开发，请将构建视为测试版。

## Windows

适用于 64 位 Windows 10 或更高版本的安装程序 (.exe)。参见 [Windows 指南](/docs/windows)。

## macOS

适用于 macOS 10.15 或更高版本的 .dmg，按芯片各有一个：Apple Silicon 或 Intel。参见 [macOS 指南](/docs/macos)。

## Linux

选择适合你发行版的指南：

- [Ubuntu / Debian](/docs/linux-ubuntu) — `.deb` 软件包
- [Arch Linux](/docs/linux-arch) — 预编译 `pacman` 软件包
- [Fedora](/docs/linux-fedora) — AppImage
- [NixOS](/docs/linux-nixos) — 通过 `appimage-run` 运行 AppImage
- [SteamOS](/docs/linux-steamos) — 适用于 Steam Deck 和 Steam Frame 的 AppImage

其他发行版请使用 **AppImage**。提供 x86_64 和 ARM64 构建，`.deb` 还提供 ARMv7。SoundNinja 需要 PipeWire 或 PulseAudio 才能出声。

这些指南中的安装脚本会在最后询问是否下载用于音轨分离和语音搜索的可选 AI 模型。每个模型都会显示大小和 Hugging Face 页面链接；直接按回车则不下载。之后也可以在设置中添加或删除。要再次询问：

```bash
curl -fsSL https://soundninja.marcus-universe.com/install/models.sh | sh
```

## 更新

在应用中打开 **帮助 → 检查更新**。也可以在设置中让 SoundNinja 启动时检查。

## 从源码构建

需要自定义构建？克隆[仓库](https://github.com/marcus-universe/SoundNinja)，安装 [Tauri 前置条件](https://v2.tauri.app/start/prerequisites/)，然后：

```bash
npm ci
npm run tauri:serve
```

生产构建：`npm run tauri:build`。

**仅限 Windows：** 每个 Windows 编译都通过 [Steinberg ASIO SDK](https://www.steinberg.net/asiosdk) 包含 ASIO。先运行一次 `npm run setup:asio`（SDK 不在 git 中）。Linux / macOS 使用 PipeWire / Core Audio — 跳过该步骤。详情：[build-from-source.md](https://github.com/marcus-universe/SoundNinja/blob/main/docs/build-from-source.md)。
