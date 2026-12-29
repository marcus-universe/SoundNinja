---
title: リモートコントロール
description: "ローカルネットワーク経由で、スマホ、Bitfocus Companion、自作のスクリプトからSoundNinjaを操作。"
order: 7
---

# リモートコントロール

SoundNinjaはローカルネットワークで待ち受け、Bitfocus Companion（または任意のHTTP/WebSocketクライアント）がサウンドを再生・停止できます。

## リモートサーバーを有効化

1. **設定 → リモート** を開きます。
2. リモートサーバーを有効にします。デフォルトポートは **7331** です。
3. 任意：トークンを設定。クライアントはBearerトークンまたは `?token=` で送ります。
4. `http://IP:PORT` URLをコピーするか、**設定 → 情報** からシステムIPをコピーします。

Windowsはサーバー初回起動時にファイアウォールの確認を出すことがあります。プライベートネットワークのアクセスを許可してください。

![ポート、トークン、アドレスを表示したリモート設定](/docs/remote.webp)

## スマホやタブレット

Web コントロールは、同じネットワークにある端末のブラウザーにボードを表示します。インストールは不要です。

1. **設定 → リモート** を開き、**Web コントロールを有効にする** をオンにします。
2. QRコードを読み取るか、もう一方の端末でリンクを開きます。

ネットワーク内でリンクを知っている人は、誰でもサウンドボードを操作できます。アクセスコードを新しくすると、古いリンクは使えなくなります。

## Bitfocus Companion

1. [Bitfocus Companion](https://bitfocus.io/companion)をインストールします。
2. [ダウンロードページ](/download#companion)からCompanionモジュールをダウンロードします。アプリとは別にバージョン管理されており、Companion Storeのパッケージはまだありません。
3. Companionで **Modules → Load module package** を開き、`.tgz` を選びます。
4. **Sound Ninja** 接続を追加。PCのIP、ポート、設定したトークンを貼り付けます。

## ボタン

プリセットには、すべてのサウンドがタブとグループごとに並びます。ページにドラッグすると、ボタンはサウンドの名前と色を表示し、再生中は緑になります。

SoundNinjaでサウンドの名前や色を変えたり、追加や削除をしたりすると、Companionも自動で更新されます。接続をオフにしてオンにし直す必要はありません。モジュールのバージョン1.1.0が必要です。色とグループにはSoundNinja 0.9.0も必要です。

バージョン1.0.0のモジュールで置いたボタンは、テキストが固定されています。プリセットをもう一度ページにドラッグするか、テキストにサウンドの変数を入力してください。

## アクション

- **Trigger Sound** — ライブドロップダウンから選ぶか、8文字のサウンドIDを入力（Companion変数が使えます）
- **Stop Sound** — IDで再生中のサウンドを1つ停止
- **Stop All** — 再生中の全サウンドを停止

SoundNinjaでは、ボタンのコンテキストメニューまたは複数選択のIDチップからサウンドIDをコピーします。

## フィードバックと変数

- **Sound Playing** — そのサウンドIDがアクティブな間はtrue（ボタン色に使う）
- **Sound Colors** — ボタンがSoundNinjaでのサウンドの色になる
- `$(soundninja:connected)` — `true` / `false`
- `$(soundninja:playing_count)` — 再生中のサウンド数
- `$(soundninja:last_triggered)` — 最後にトリガーしたサウンドID
- `$(soundninja:sound_ID)` — そのIDのサウンドの名前。例：`$(soundninja:sound_a1b2c3d4)`

## HTTP API（上級）

ベースパス：`/api/v1`

- `GET /info` — アプリ名、バージョン、プロトコル、トークンが必要か
- `GET /sounds` — サウンド一覧（id、name、tabs、active、color）
- `GET /state` — サウンド、現在再生中のID、タブとそのグループ
- `POST /trigger` に `{ "id" }` — サウンドを再生
- `GET /trigger/:id` — 再生（ブラウザで簡単にテスト）
- `POST /stop` に任意の `{ "id" }` — 1つまたはすべて停止
- `GET /ws` — ライブ状態。trigger/stopコマンドを受信
