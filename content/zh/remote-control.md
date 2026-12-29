---
title: 远程控制
description: "通过本地网络，用手机、Bitfocus Companion 或你自己的脚本触发 SoundNinja。"
order: 7
---

# 远程控制

SoundNinja 可以在本地网络上监听，让 Bitfocus Companion（或任何 HTTP/WebSocket 客户端）播放和停止音效。

## 启用远程服务器

1. 打开 **设置 → 远程**。
2. 启用远程服务器。默认端口为 **7331**。
3. 可选：设置令牌。客户端必须以 Bearer 令牌或 `?token=` 发送。
4. 复制 `http://IP:PORT` URL，或从 **设置 → 关于** 复制系统 IP。

Windows 可能在服务器首次启动时显示防火墙提示。请允许专用网络访问。

![远程设置：端口、令牌和地址](/docs/remote.webp)

## 手机或平板

网页控制会在同一网络中设备的浏览器里显示你的音板，无需安装任何东西。

1. 打开 **设置 → 远程**，开启 **启用网页控制**。
2. 扫描二维码，或在另一台设备上打开链接。

网络中任何拿到链接的人都能控制音板。更换访问码后，旧链接将失效。

## Bitfocus Companion

1. 安装 [Bitfocus Companion](https://bitfocus.io/companion)。
2. 从[下载页面](/download#companion)下载 Companion 模块。它的版本号独立于应用，目前还没有 Companion Store 软件包。
3. 在 Companion 中：**Modules → Load module package**，选择 `.tgz`。
4. 添加一个 **Sound Ninja** 连接。粘贴电脑 IP、端口，以及你设置的令牌。

## 按钮

预设按标签页和分组列出所有音效。拖一个到页面上，按钮就会显示音效的名称和颜色，播放时变为绿色。

在 SoundNinja 中重命名、改颜色、添加或删除音效，Companion 会自动跟上，不再需要关闭再打开连接。这需要模块版本 1.1.0；颜色和分组还需要 SoundNinja 0.9.0。

用 1.0.0 版模块放置的按钮文字是固定的。请把预设再拖到页面一次，或把音效的变量填为文字。

## 动作

- **Trigger Sound** — 从实时下拉列表选择，或输入 8 位音效 ID（可使用 Companion 变量）
- **Stop Sound** — 按 ID 停止一个正在播放的音效
- **Stop All** — 停止所有正在播放的音效

在 SoundNinja 中，从按钮上下文菜单或多选 ID 芯片复制音效 ID。

## 反馈和变量

- **Sound Playing** — 该音效 ID 处于活动状态时为 true（用于按钮颜色）
- **Sound Colors** — 按钮使用该音效在 SoundNinja 中的颜色
- `$(soundninja:connected)` — `true` / `false`
- `$(soundninja:playing_count)` — 正在播放的音效数量
- `$(soundninja:last_triggered)` — 上次触发的音效 ID
- `$(soundninja:sound_ID)` — 该 ID 的音效名称，例如 `$(soundninja:sound_a1b2c3d4)`

## HTTP API（高级）

基础路径：`/api/v1`

- `GET /info` — 应用名称、版本、协议、是否需要令牌
- `GET /sounds` — 音效列表（id、name、tabs、active、color）
- `GET /state` — 音效、当前正在播放的 ID，以及标签页和其中的分组
- `POST /trigger` 带 `{ "id" }` — 播放音效
- `GET /trigger/:id` — 播放（便于在浏览器中测试）
- `POST /stop` 带可选 `{ "id" }` — 停止一个或全部
- `GET /ws` — 实时状态；接收 trigger/stop 命令
