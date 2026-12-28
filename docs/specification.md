# EucalyCommands・Terminal 機能仕様書

> この文書は独立実装の参考資料です。本アプリの操作方法は [操作ガイド](tauri.md)、自動起動や承認の条件は [コマンドの実行ルール](implementation.md#コマンドの実行ルール) を参照してください。

## 1. 目的と基本概念

Eucalyは、ローカル開発で使用するシェル、長時間実行コマンド、開発サーバー、Worker、ログ表示をプロジェクト単位でまとめるデスクトップアプリである。

| 要素 | 定義 | 典型例 |
|---|---|---|
| Workspace | 複数のProjectを整理する上位単位 | 業務開発、個人開発 |
| Project | プロジェクトルートを持つ管理単位 | Webアプリのリポジトリ |
| Command | 登録済みのシェルコマンド。起動・停止・再起動の対象 | `npm run dev`、`php worker.php` |
| Terminal | ユーザーが任意のコマンドを打てる通常のシェルセッション | Git、SSH、調査コマンド |
| Process | CommandやTerminalの実行インスタンス | 稼働中のプロセスとその出力 |
| Sidebar | プロジェクト、セクション、プロセスの選択・操作UI | ターミナル切替 |

## 2. Commandsの機能

### 2.1 登録・編集・整理

- プロジェクトに任意のCommandを登録する。
- 名前、実行するシェルコマンド、作業ディレクトリ、環境変数、起動・再起動設定を管理する。
- サイドバーからCommandを選択して出力を確認する。
- Commandの名称変更、並び替え、削除が可能。
- 使用頻度の低いCommandを「Lesser used」としてメイン一覧から整理できる。
- `eucaly.yml`から定義を読み込めるほか、ローカル状態に保持するCommandも扱う。

### 2.2 個別ライフサイクル操作

| 操作           | 仕様・前提                                   |
| ------------ | --------------------------------------- |
| Start        | 停止中の信頼済みCommandを起動する。利用制限・信頼状態を確認する。    |
| Stop         | eucaly自身が管理ハンドルを持つ実行中Commandを停止する。      |
| Restart      | 既存プロセスの停止に成功後、保存済みの最新設定とターミナルサイズで再起動する。 |
| Clear output | プロセスは停止せず、ターミナルの保持済み出力だけを消去する。          |

**注意:** 前回セッションから引き継いだ（adopted）プロセスは実行中として追跡できても、権威あるプロセスハンドルがない場合、通常のStop/Restartを実行できない。

### 2.3 プロジェクト一括操作

| 操作 | 対象                                          |
|---|---|
| Start auto-start | `auto_start: true` の信頼済みCommand             |
| Start all | プロジェクト内の信頼済みCommand全件                       |
| Stop all | プロジェクト内の実行中Command。adoptedプロセスの停止は失敗する場合がある |
| Restart running | eucaly管理下で現在稼働中の信頼済みCommand                 |
| Restart all | 停止中も含む信頼済みCommand。未信頼のCommandはスキップ          |

一括操作の対象はCommandであり、通常のTerminalセッションをすべて停止するという意味ではない。

### 2.4 Auto-start

- Commandに `auto_start` を設定できる。
- `eucaly.yml`での省略時デフォルトは `true`。
- 起動可能な信頼済みCommandが自動起動の対象となる。
- 「アプリの起動時」と「プロジェクトの読み込み時」などの細かい条件は製品バージョンによるため、実運用では対象環境で検証すること。

### 2.5 Auto-restart

- `auto_restart: true` で実行中Commandの予期しない終了・クラッシュに対する再起動を有効化する。
- 単発コマンドの正常終了でも再起動が観察される公式テスト例があり、ビルドのような単発処理では注意を要する。
- 明示的にStopした場合、同じ実行に対して再起動しない。
- 再起動時は直前の出力を保持し、ターミナルに再起動バナーを出す。
- **60秒のスライディングウィンドウ内で10回再起動すると自動再起動を一時停止**し、exhausted状態を示す。
- 未信頼Commandや通常のTerminalには適用しない。
- アプリ終了処理中はクラッシュ再起動しない。

### 2.6 ファイル変更に基づく再起動

- `restart_when_changed` にプロジェクトルート相対のglobを設定する。
- 対象Commandが稼働している間、該当ファイルの変更を検知してプロセスを再起動する。
- `src/**/*.ts`、`config/**`、`**/*.go` などを指定できる。
- このマッチャーの `*` はパス区切りにもマッチするため、監視範囲を明示的に絞る。
- 絶対パス、`..` を含むパターン、プロジェクト外に解決される監視ルートをスキップする。
- 監視開始時点でルートが存在しなければ登録されない。
- 稼働中にパターンを変更しても監視設定は再登録されず、Commandの再起動が必要。
- ファイルイベントに対して2段階の固定500ms抑制処理が行われる。最後のイベントから500ms待つ一般的なtrailing-edge debounceとは異なる。
- クラッシュによるAuto-restartとファイル監視によるRestartは独立した仕組み。

## 3. `eucaly.yml` 設定仕様

ファイルの配置場所: プロジェクトルート直下の `eucaly.yml`。

### 3.1 サンプル

```yaml
name: sample-web-app
icon_initials: SW

processes:
  Frontend:
    command: npm run dev
    working_dir: frontend
    auto_start: true
    auto_restart: false
    restart_when_changed: []
    env:
      NODE_ENV: development

  Worker:
    command: php worker.php
    working_dir: backend
    auto_start: false
    auto_restart: true
    restart_when_changed:
      - src/**/*.php
      - config/*.php
    env:
      APP_ENV: local

  Logs:
    command: tail -f storage/logs/app.log
    auto_start: false
```

> 上記は設定形式の例であり、パス・コマンド・各プログラムが存在することを前提とする。

### 3.2 項目

| キー | 型 | 既定・条件 | 説明 |
|---|---|---|---|
| `name` | string | 任意 | Project名 |
| `icon` | string | 任意 | プロジェクトアイコンのパス |
| `icon_initials` | string | 任意 | アイコンに使用するイニシャル |
| `processes` | mapping | 任意 | Command名をキーとした定義集合 |
| `processes.<name>.command` | string | Commandの必須要素 | 実行コマンド |
| `working_dir` | string/null | 省略可能 | 作業ディレクトリ。相対パスはProjectルート基準 |
| `auto_start` | boolean | **省略時true** | 自動起動 |
| `auto_restart` | boolean | **省略時false** | 自動再起動 |
| `restart_when_changed` | array[string] | 省略可能 | 変更監視glob |
| `env` | mapping[string,string] | 省略可能 | 環境変数。数値やboolに見える値は引用符で文字列にする |

### 3.3 制約・同期

- `eucaly.yml`の最大サイズは **1MB**。
- 空ファイルやコメントだけのファイルは空設定として扱う。
- 相対`working_dir`はProjectルート基準。ローカル絶対パスはProject内に解決される場合に限り許可される。WSL UNCルートではProject内の相対パスを使う。
- ファイル設定とアプリのローカル実行状態は別に管理される。
- 外部変更は変更通知・同期の対象。設定ファイルの変更だけで、既存プロセスが無条件に再起動されるわけではない。
- 未信頼の設定を含むリポジトリの取得直後は、明示的な信頼確認が必要となり得る。

## 4. Terminalの機能

### 4.1 基本動作

- 通常のシェルセッションを起動し、対話的な文字入力・コマンド実行を行う。
- Commandの標準出力/エラー出力をライブ表示する。
- サイドバーから別プロセスを選択して表示を切り替える。
- 画面の切り替え・再接続はプロセスを再起動しない。
- 通常TerminalとCommandは共通のターミナル表示エンジンを利用する。
- `vim`、`less`、`fzf`などマウス入力を要求するTUIにも対応する。

### 4.2 出力履歴と追従

| 仕様 | 値/動作 |
|---|---|
| 履歴行数上限 | 最大10,000行（現行実行分） |
| 生出力上限 | 10MiB |
| 上限超過時 | 古い出力を削除して7.5MiBまで縮小 |
| Follow | 下端にいると新規出力に自動追従 |
| スクロール中 | メインバッファでは追従を解除し、現在位置を維持 |
| 代替画面 | アクティブなalternate screenは追従を維持 |
| Clear | 保持している表示内容のみを消去。実行は継続 |
| 永続性 | 実行中プロセスの表示は再接続可能。ただしアプリ再起動を跨ぐ恒久的ログ保管ではない |

### 4.3 選択・コピー・マウス

- ドラッグで文字選択、ダブルクリックで単語、トリプルクリックで表示行を選択。
- macOSは `Cmd+C`、Windows/Linuxは `Ctrl+Shift+C` でコピー。
- 右クリックのコンテキストメニューからコピーや出力クリアが可能。
- TUIがマウスを占有する場合、UI上で `TUI controls mouse` と `Text selection on` を切り替える。
- `Text selection on` のときは、マウスを使った文字選択・ローカルメニュー・リンク操作が可能。

### 4.4 レンダリング・エスケープシーケンス

- 標準色、インデックスカラー、24-bit true colorのSGR表示に対応。
- Retina/HiDPIでネイティブ解像度のフォント描画に対応。
- カーソル状態、代替画面、bracketed paste、マウスモードを管理。
- OSCリンク、OSCタイトル更新などを取り扱う。
- Kittyキーボードプロトコルに関する公式資料がある。
- 画像系プロトコルなど一部機能は一般的なターミナルと同等とは限らないため、必要に応じて個別検証する。

### 4.5 検索・リンク・編集

- Terminal出力の検索機能がある。
- URLやファイルパスを認識し、リンクとして扱う仕組みがある。
- エディタや外部ターミナルなどのツール連携設定が存在する。
- 実際に使用可能なクリック修飾キーやエディタごとの引数はOS・設定に依存するため、セットアップ後に確認する。

### 4.6 セッション表示の再接続

- 別のCommand/Terminalを選び直したとき、最新出力に再同期する。
- 表示が最新ならストリーミングを継続、古ければターミナルの最新スナップショットを取り直す。
- スクロール位置によって履歴を追加ページ取得する場合がある。
- 画面のサイズ変更に応じてPTYサイズをデバウンス付きで更新する。

## 5. Sidebar / Project / Workspace

### 5.1 Sidebar

- Projectとそのプロセスをセクション別に表示。
- 選択中のCommand/Terminalが右側ターミナルペインに表示される。
- フィルタリング、セクション折りたたみ、並び替え、プロセスのお気に入り登録に対応。
- Commandごとの稼働状態をインジケーターで表示する。
- CPU/メモリ利用状況の表示機能を持つ。

### 5.2 Workspace

- 複数のProjectを上位グループで管理できる。
- Workspaceごとのウィンドウ表示に対応する。
- Workspace表示を切り替えても、既に起動した別WorkspaceのCommandを停止する操作ではない。

## 6. Activity Monitor

- eucalyが管理するプロセスの動作状況を一覧で確認する。
- CPU使用率、メモリ使用量、PID、ポートおよびプロセス階層などの調査に利用する。
- プロセスツリーと一覧を使って、実行中のプロセスおよび子プロセスの関係を調べられる。
- 不要なプロセスのKill操作に利用できる。
- 計測対象や各OSの権限によって表示可能な項目が異なる可能性がある。

## 7. キーボード操作・Command Palette

macOSのCmdはWindows/Linuxで概ねCtrlに相当する。正確な組み合わせはOSのキー設定画面と公式ショートカット表を優先する。

| 操作 | デフォルト例 |
|---|---|
| Command Palette | `Cmd/Ctrl + K` |
| サイドバーとTerminalのフォーカス切り替え | `Ctrl + \\`（公式Help記載） |
| 位置指定でProject/Processへジャンプ | `Cmd/Ctrl + 1〜9` |
| Project選択時: 自動起動対象を起動 | `S` |
| Project選択時: 全Commandを起動 | `A` |
| Project選択時: 全Commandを停止 | `P` |
| Project選択時: 稼働中Commandを再起動 | `R` |
| Process選択時: 起動/停止 | `S` |
| Process選択時: 再起動 | `R` |
| Process選択時: 出力クリア | `C` |

- Command Paletteで操作検索と実行、Quick jumpなどを利用できる。
- ショートカットの設定変更が可能。
- サイドバーにフォーカスがある場合の単一キー操作は、ターミナルへ文字入力する場合とは区別される。

## 8. 通知

- Commandの状態変化や異常に対するアプリ内通知、ネイティブ通知の仕組みがある。
- 自動再起動が上限に達し一時停止した際、通知レベルに応じてアプリ内Toastまたはデスクトップ通知を表示する。
- 成功した再起動のたびに必ずOS通知が送られるわけではない。
- 通知レベル `Important`/`All` は一時停止アラートを許可、`None` は通知を抑制する。
- スクリプトから通知を発火させる機能やBell音に関する公式ドキュメントがある。

## 9. 信頼とセキュリティ

- `eucaly.yml`から読み込んだ未信頼Commandは明示的に承認されるまで起動を阻止する。
- Start/Restartの一括操作でも未信頼Commandは実行対象から外れる。
- 設定ファイルには任意のシェルコマンドを記述できるため、取得元が不明なリポジトリでは承認前の内容確認が必要。
- `env` に秘密情報を直接書いてGitへコミットしない。シークレット管理を別途行う。
- 長期間のバックグラウンド常駐はeucalyのデスクトッププロセス管理と切り分けて考える。

## 10. CLI / 外部操作

eucaly CLIからProjectおよびProcessの確認・操作が可能。

- `eucaly doctor`: 接続・API互換性・ステータスなどの診断。
- `eucaly --version`: CLIバイナリ自身のバージョンを表示。
- `eucaly version`: 稼働アプリへ接続し、アプリバージョンを報告。
- `eucaly projects`: Projectの作成・確認・変更・削除。
- `eucaly processes`: CommandやTerminalなど個別プロセスの確認・操作。
- `eucaly commands`: `start-all`、`stop-all`、`restart-all` などの一括操作。

> 各CLIコマンドの完全なオプションやJSON出力形式は公式CLIリファレンスを参照すること。

## 11. 非機能仕様・運用制約

| 項目 | 内容 |
|---|---|
| プラットフォーム | macOS、Windows、Linuxを対象とする製品。OS固有のキーバインドやプロセス管理には差がある |
| ターミナル履歴 | 10,000行・10MiBの二重上限。ログアーカイブ用途ではない |
| 設定サイズ | `eucaly.yml`は1MBまで |
| クラッシュループ保護 | 自動再起動は60秒間に10回で停止 |
| プロセス所有権 | 復旧・引継ぎ済みプロセスは通常のStop/Restartに制約がある |
| 監視範囲 | Project内の安全なパスに制限。大規模リポジトリの広範な再帰監視は注意 |
| 設定反映 | `eucaly.yml`と実行中プロセスは別状態。変更のたびにプロセスが自動的に再起動するとは限らない |
| 終了後の永続運用 | systemd、Docker、PM2、tmux等の代替には必ずしもならない |

## 12. 代表的なユースケース

### ケースA：フロントエンド＋バックエンド＋Worker

1. Projectに3つのCommandを登録する。
2. 開発サーバー2件は `auto_start: true` にする。
3. Workerはクラッシュ時のみ再起動させる設定にする。
4. Sidebarから各出力を選び、エラーを確認する。
5. 問題が起きたら該当CommandだけRestartする。

### ケースB：ログ監視

1. `tail -f` 等をCommandに登録する。
2. 任意の名称をつけ、必要なときだけStartする。
3. 出力検索、スクロール、コピーで障害原因を調べる。
4. 長期保存が必要な場合はログファイルや外部収集システムも併用する。

### ケースC：リポジトリ共通セットアップ

1. `eucaly.yml`をProjectルートに配置する。
2. Gitで共有する。
3. メンバーはProjectを追加し、登録Commandの内容を確認する。
4. 信頼確認を経て起動する。
5. 個人固有の機密情報はYAMLに含めず、別の環境設定で扱う。

## 13. 公式情報だけでは断定しない項目

以下は本資料作成時点では**未確認**とする。

- SSHホストの専用ブックマーク管理の有無と仕様。
- 同一ウィンドウ内での任意の縦横ペイン分割の可否・上限。
- セッションやプロセスの自動復帰がOSシャットダウン・強制終了の全ケースで保証されるか。
- すべてのOSにおけるシェル起動方法と環境変数継承の厳密な優先順位。
- 大量ログ表示時の描画パフォーマンス数値とCPU/メモリ使用上限。
- eucalyを閉じた後に任意のCommandが確実に常駐し続けるという保証。

## 14. 公式参考資料

- [Commands概要](https://eucalyterm.com/docs/commands)
- [Start / Stop / Restart](https://eucalyterm.com/docs/commands/start-stop-restart)
- [Auto-restart](https://eucalyterm.com/docs/commands/auto-restart)
- [File-watch Auto-restart](https://eucalyterm.com/docs/commands/file-watch-auto-restart)
- [eucaly.yml概要](https://eucalyterm.com/docs/projects/eucaly-yml)
- [Trust and Security](https://eucalyterm.com/docs/commands/trust-security)
- [Terminal basics](https://eucalyterm.com/docs/terminal/basics)
- [Terminal session persistence](https://eucalyterm.com/docs/terminal/persistent-sessions)
- [Terminal reattach behavior](https://eucalyterm.com/docs/terminal/reattach)
- [Activity monitor](https://eucalyterm.com/docs/activity/activity-monitor)
- [Keyboard shortcuts](https://eucalyterm.com/docs/keyboard-shortcuts/default-reference)
- [Execution profiles](https://eucalyterm.com/docs/environment/execution-profiles)
- [eucaly CLI overview](https://eucalyterm.com/docs/cli/overview)
- [公式Help](https://eucalyterm.com/help)
