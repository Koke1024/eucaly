# Eucaly の実装と検証

操作方法とビルド手順は [操作ガイド](tauri.md)、AI クライアントからの操作は [MCP 連携](mcp.md) にまとめています。

## アプリの構成

Eucaly は Tauri 2 のデスクトップアプリです。Rust がウィンドウと OS 連携を管理し、OS の WebView に React の画面を表示します。コマンドと対話ターミナルは同梱の Node.js で動く別プロセスが管理します。

| 担当 | 主なファイル | 処理 |
| --- | --- | --- |
| デスクトップ | `src-tauri/src/main.rs`、`engine.rs`、`desktop.rs` | ウィンドウ、トレイ、通知、ログイン時起動、グローバルショートカット、実行エンジンの起動と終了 |
| 画面 | `src/renderer/App.tsx`、`useWorkspaceModel.tsx` | ワークスペースの状態、サイドバー、タブ、分割表示、設定画面 |
| 画面とエンジンの通信 | `src/renderer/tauri-bridge.ts`、`src/tauri/engine.ts` | Tauri コマンド、順序付きの出力配信、Rust と Node.js 間の標準入出力、保存先の二重使用防止 |
| プロセス管理 | `src/main/manager.ts`、`pty.ts`、`output.ts` | node-pty による起動・入出力、xterm.js の端末状態、再起動、停止 |
| 起動と監視 | `src/main/launch-settings.ts`、`health.ts`、`diagnostics.ts` | 依存順、環境、ヘルスチェック、起動前の検査 |
| 設定と履歴 | `src/main/store.ts`、`library.ts`、`history.ts`、`logs.ts` | 状態の保存、設定とテンプレートのバックアップ、実行履歴、統合ログ |
| 外部操作 | `src/cli/index.ts`、`src/mcp/`、`src/shared/desktop-client.ts` | CLI と MCP から起動中のアプリへの接続、入力検証、読み取り専用モード |

## コマンドの実行ルール

### 承認と設定の同期

- `src/main/config.ts` は実行文字列、作業ディレクトリ、環境変数、自動起動・自動再起動の設定、監視パターンから承認用のハッシュを計算します。起動時に承認済みの内容と照合します。
- YAML を外部で編集したときや MCP から実行設定を変更したときは、実行内容の再承認が必要です。タグ、お気に入り、表示順の変更では承認が維持されます。MCP での編集には、承認用ハッシュとは別に競合検出用の `revision` を使います。
- 作業フォルダーはプロジェクト内の実在するディレクトリに限ります。ファイルを開く操作でも実パスを解決し、プロジェクト外への移動を拒否します。
- コマンドの起動と対話シェルの作成には Windows で `COMSPEC`（既定は `cmd.exe`）、macOS で `SHELL`（既定は `/bin/sh`）を使います。同時実行数の既定は32です。

### 自動起動・再起動

| 条件 | 動作 |
| --- | --- |
| アプリ起動 | 自動起動が有効な承認済みコマンドを依存順に起動します。初回インポートや承認だけでは起動しません。 |
| 予期しない終了 | 自動再起動が有効な場合は、終了コードが 0 でも再起動します。手動停止とアプリ終了は対象外です。 |
| 再起動の上限 | 60秒以内に10回再起動した後に再び終了すると `exhausted` で停止します。手動起動で上限のカウントをリセットします。 |
| ファイル変更 | 起動時に存在する監視ルートを登録します。変更通知を500ミリ秒ずつ2段階でまとめ、後続のイベントで待ち時間を延長しません。パターンの変更は次の起動で反映します。 |
| 本番環境 | 自動起動と自動再起動は無効です。起動・停止・再起動にはデスクトップでの確認が必要です。 |

監視パターンの `*` はディレクトリの区切りにも一致します。依存パッケージまで監視しないよう、対象ディレクトリを絞ります。

## 出力と実行履歴

| データ | 保持範囲 | 保存先 |
| --- | --- | --- |
| ターミナル | 最大10,000行。生の出力は10 MiBを超えると約7.5 MiBまで縮小 | メモリ |
| 統合ログ | プロジェクトごとに最大1,500行、合計約52万文字、1行の先頭4,096文字まで | メモリ |
| 実行履歴 | プロジェクトごとに完了した直近200件と実行中の記録 | `history.json` |
| 設定のバックアップと変更履歴 | 設定・テンプレートは最大15世代、変更履歴は直近200件 | `preferences-history.json` |

ターミナルの再接続では、保存した画面状態と出力の連番を照合して表示を同期します。通常起動では出力履歴を新しくし、再起動では履歴に区切りを入れて継続します。出力を消去すると該当コマンドの統合ログも消えます。実行履歴には実行時刻、PID、再起動の種類と回数、終了結果などを記録し、出力本文や環境変数は保存しません。

## 終了と復旧

ウィンドウを隠しても実行エンジンは動作を続けます。通常終了時にはアプリが所有するコマンド、対話ターミナル、子プロセスを停止してローカル API を閉じます。

強制終了後に残ったプロセスは、`sessions.json` に記録した PID と作成時刻が一致する場合に `adopted` として追跡します。元の疑似端末（PTY）との接続がないため、入出力や通常の停止・再起動はできません。終了を検出した時点で `exited` になります。

## デスクトップと外部操作の境界

- 画面の権限とコンテンツの読み込みは `src-tauri/capabilities/main.json` と `src-tauri/tauri.conf.json` で制限します。Rust はローカルのワークスペース画面との通信を受け付け、外部ページへの移動を拒否します。
- `src/main/api.ts` は `127.0.0.1` のみで待ち受けます。Bearer トークンと Host を検証し、Origin を含む要求を拒否します。リクエスト本文の上限は 2 MiB です。通常の接続情報は `connection.json`、読み取り専用の接続情報は `connection-readonly.json` に保存します。読み取り専用トークンでは API 側でも変更操作を拒否します。
- `src/main/managed-ui.ts` はレイアウトやデスクトップ設定の要求を検証し、1つのウィンドウが処理した結果を全ウィンドウに反映します。資格情報の操作や本番実行の承認はデスクトップ内部に限定します。
- `src/main/protected-variables.ts` は保護された環境変数を OS の資格情報ストアから起動時に取得します。通常の環境変数は平文で保存されます。コマンドが出力した機密値はログや MCP の応答に含まれる可能性があります。

## 自動テスト

リポジトリのルートで `npm ci` を実行してから、対象のテストを選びます。アプリを起動するテストは一時的な保存先を使います。

| コマンド | 前提と検証範囲 |
| --- | --- |
| `npm run check` | 型検査、CLI・MCP のビルド、設定・プロセス・監視・API・MCP のテスト。全件の実行には POSIX シェルと POSIX のファイル権限を扱える環境が必要です。 |
| `npm run test:mcp` | `npm run build` の後に実行。stdio 接続、ツール一覧、読み取り専用モード、承認、実際の端末の入出力を検証します。 |
| `npm run tauri:test:engine` | `npm run tauri:prepare` の後に実行。同梱 Node.js、PTY、MCP、端末のサイズ変更、二重起動の拒否、ホスト切断時の終了を確認します。 |
| `npm run tauri:test:app` | ビルドした macOS の `Eucaly.app` を起動し、MCP 接続、PTY、設定保存、終了時の後処理を確認します。 |
| `npm run tauri:test:mcp:windows` | Windows の配布フォルダー作成後に実行。診断、起動設定、ログ検索、バックアップ、デスクトップ設定とレイアウトの復元を確認します。 |

Windows では MCP の通常テストと実際の端末を使うテストを分けています。ConPTY の通信が処理後も残る場合があるため、端末のテストに Node.js の `--test-force-exit` を使います。

### macOS の画面と常駐動作

アプリをテスト用にビルドし、確認したい項目に対応するコマンドを実行します。各試験の結果は `artifacts/tauri-native-report.json` に記録されます。

```sh
npm run tauri:prepare
node scripts/tauri.mjs build --features smoke-test --bundles app

# WebView の操作とターミナル描画
EUCALY_NATIVE_UI_TEST=1 node scripts/tauri-app-test.mjs

# プロジェクトの並べ替えと保存
EUCALY_NATIVE_UI_TEST=1 EUCALY_PROJECT_DRAG_TEST=1 node scripts/tauri-app-test.mjs

# ウィンドウを隠した状態でのプロセス維持と終了
EUCALY_NATIVE_UI_TEST=1 EUCALY_TRAY_TEST_ONLY=1 node scripts/tauri-app-test.mjs

# 配布用の通常ビルドに戻す
node scripts/tauri.mjs build --bundles app
```

試験専用の IPC と JavaScript は `smoke-test` を有効にしたときだけ組み込まれます。パッケージ処理は試験用の実行ファイルを検出すると中断します。ドラッグ試験は WebView 内でイベントを生成します。実際のマウス操作や OS のメニュー操作は実機で確認します。

### 配布フォルダーの確認

1. アプリを起動し、配布フォルダーで Windows は `.\eucaly.cmd doctor --json`、macOS は `./eucaly doctor --json` を実行して `connected` が `true` になることを確認します。
2. 一時プロジェクトにコマンドを登録して起動し、タグの編集やプロジェクトの並べ替えで PID と承認が変わらないことを確認します。
3. 対話ターミナルに入力し、ウィンドウを閉じてからトレイやメニューバーで再表示します。Windows では最小化でも同じ確認を行います。
4. **Eucaly を終了** を選び、管理プロセスの停止と `connection.json`、`connection-readonly.json` の削除を確認します。

Windows の配布処理では実行ファイルの CPU 種別、Node-API、依存 DLL、同梱ファイルの構成を検証します。結果は配布フォルダーの `package-verification.json` に保存されます。

## 技術資料

Tauri の公式資料を参照できます。[外部バイナリの同梱](https://v2.tauri.app/develop/sidecar/)、[Rustから画面へのChannel](https://v2.tauri.app/develop/calling-frontend/)、[Dialog](https://v2.tauri.app/plugin/dialog/)、[Clipboard](https://v2.tauri.app/plugin/clipboard/)、[Opener](https://v2.tauri.app/plugin/opener/)、[Notification](https://v2.tauri.app/plugin/notification/)、[System Tray](https://v2.tauri.app/learn/system-tray/)。
