---
title: SteamOS
description: 用 AppImage 在 Steam Deck 或其他 SteamOS 设备上运行 SoundNinja。
order: 2.5
parent: installation
---

# 在 SteamOS 上安装

SteamOS 的系统分区是只读的，系统更新会清除用 `pacman` 安装的软件包。请使用 AppImage：它放在你的主目录里，更新后依然保留。

## 系统要求

- Steam Deck（x86_64），或 Steam Frame 等 ARM 设备（ARM64）
- 安装时需要桌面模式

## 安装

1. 长按电源键，选择**切换至桌面**。
2. 从[下载页面](/download?os=linux&distro=steamos)下载 AppImage：Steam Deck 选 x86_64，Steam Frame 选 ARM64。
3. 赋予执行权限。在 Dolphin 中右键点击文件，选择**属性 → 权限 → 可执行**。或者在 Konsole 中运行：

   ```bash
   chmod +x ~/Downloads/soundninja-linux-*.AppImage
   ```

4. 双击文件启动 SoundNinja。

## 在游戏模式中使用

请先把 AppImage 移到 `~/Applications` 之类的固定文件夹。Steam 会保存路径。

1. 在桌面模式下打开 Steam，选择**游戏 → 添加非 Steam 游戏到我的库**。
2. 点击**浏览**，选中 AppImage 并确认。
3. 回到游戏模式后，SoundNinja 位于**库 → 非 Steam**。

## 更新

下载新的 AppImage，替换旧文件。保持文件名不变，这样 Steam 快捷方式仍然有效。

## 卸载

删除 AppImage，并从 Steam 库中移除快捷方式。 你的设置保留在 `~/.local/share/com.soundninja.dev`。想彻底清除，请一并删除该文件夹。

## 故障排除

- **启动时提示 FUSE 错误：** 在命令后加上 `--appimage-extract-and-run`。它会把应用解压到临时文件夹，而不是挂载。
- **窗口一直是白屏：** 先更新到最新版本。如果仍然出现，在启动命令前加上 `WEBKIT_DISABLE_DMABUF_RENDERER=1`，并[告诉我们](https://github.com/marcus-universe/SoundNinja/issues)。

并非所有发行版都已测试。发现问题？[提交 issue](https://github.com/marcus-universe/SoundNinja/issues)。
