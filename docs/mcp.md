# Eucaly 1.9.1 の MCP 連携

デスクトップアプリと同じ配布フォルダーの MCP サーバーを組み合わせます。通常は39ツール、読み取り専用では16ツールです。

## Windows で接続する

1. 作業中のターミナルやコマンドを停止できるタイミングで、旧版のトレイメニューから「Eucaly を終了」を選びます。×ボタンでは常駐が続きます。
2. 1.9.1 の `Eucaly.exe` を開きます。同じフォルダーで次のコマンドを実行し、使うクライアントに合わせて接続設定を表示します。

```powershell
.\eucaly-mcp.cmd --version
.\eucaly-mcp.cmd --config codex
.\eucaly-mcp.cmd --config json
```

3. クライアントの既存の `eucaly` 登録を更新して再接続します。設定の表示だけでは登録は変わりません。Windows の起動コマンドは配布版の `eucaly-node.exe`、引数は同じフォルダーの `engine/eucaly-mcp.cjs` です。
4. `eucaly_doctor` の `connected` が `true`、`appVersion` が `1.9.1` で、ツール一覧に `eucaly_get_launch` があれば新版に接続しています。アプリだけ更新した場合、ツール一覧は旧版のままです。

macOS では同梱の `./eucaly-mcp` を使います。読み取り専用にする場合は、設定生成時に `--read-only` を追加します。

## 別の場所やクライアントで使う

配布版（Tauri）は追加Node.jsなしで使用できる。配布フォルダの `eucaly-mcp`（Windowsは `eucaly-mcp.cmd`）に `--config json` または `--config codex` を付けて実行し、生成した接続設定を使う。以下はNode.jsでソース版・単体サーバーを実行する場合の手順。

ソースからビルドする場合:

```sh
npm ci
npm run build
node bin/eucaly-mcp.cjs --config json
node bin/eucaly-mcp.cjs --config codex
```

`--config` は、そのマシンのNode実行ファイル、MCPバンドル、保存先の絶対パスを含む設定を標準出力へ表示する。AIクライアントの設定ファイルは変更しない。プロジェクトやサーバーファイルを移動した場合は再生成する。

`npm run build` が生成する `dist/mcp/index.cjs` は単体の `eucaly-mcp.cjs` として別の場所へコピーして使える（Tauri版の配布物には `engine/eucaly-mcp.cjs` として同梱する）。このファイルはNodeの標準モジュール以外の依存を同梱しているため、ソースや `node_modules` をコピーせずに利用できる。

```sh
node /absolute/path/to/eucaly-mcp.cjs --config json
```

実際のMCP起動設定には `node` とスクリプトの絶対パスを指定する。`npm run mcp` はnpmの実行メッセージが標準出力に混じるため、クライアントの起動コマンドには使わない。MCP実行中の標準出力はJSON-RPC専用で、診断は標準エラーに出力する。

アプリの保存先を変更した場合は、MCP側も同じ `EUCALY_HOME` にする。

```sh
EUCALY_HOME=/absolute/custom/home node bin/eucaly-mcp.cjs --config codex
```

既定は `~/.eucaly`。ポートや認証トークンをクライアント設定へ転記する必要はない。毎回 `connection.json` を読み直すため、アプリ再起動後のポート・トークン変更にも追従する。

## 公開ツール一覧

| ツール | 用途 |
|---|---|
| `eucaly_doctor` | 接続とバージョンの確認 |
| `eucaly_get_settings` | アプリ設定を取得 |
| `eucaly_update_settings` | 指定した設定だけ更新 |
| `eucaly_list_workspaces` | Workspace一覧 |
| `eucaly_create_workspace` | Workspace作成 |
| `eucaly_update_workspace` | Workspace名の変更 |
| `eucaly_list_projects` | Project一覧、ルート、同期エラーの確認 |
| `eucaly_create_project` | 既存フォルダをProjectに登録 |
| `eucaly_update_project` | 名前、所属Workspace、折り畳み、ピン固定の変更 |
| `eucaly_sync_project` | 外部で編集した `eucaly.yml` を再読込 |
| `eucaly_list_commands` | Command定義・タグ・状態・信頼状態の一覧、タグ検索 |
| `eucaly_get_command` | 編集用revisionと実行内容のhashを取得 |
| `eucaly_create_command` | ローカルCommand作成 |
| `eucaly_update_command` | Commandの部分更新、競合検出 |
| `eucaly_trust_command` | 指定hashの実行内容を明示的に承認 |
| `eucaly_control_command` | 明示的なstart / stop / restart / clear |
| `eucaly_read_output` | CommandまたはTerminalの出力末尾を取得 |
| `eucaly_diagnose_command` | 指定コマンドの作業フォルダー、実行ファイル、終了コード、依存関係、原因候補、直近12行、ヘルスチェック最大60回 |
| `eucaly_check_port` | ローカルのTCPポートの使用状況と、取得できる場合は所有者の名前・PID・プロジェクト |
| `eucaly_search_logs` | 統合ログの検索。コマンド、レベル、本文、除外、正規表現、大文字小文字を指定 |
| `eucaly_run_history` | 開始・終了時刻、終了コード、再起動回数、起動理由を新しい順に取得 |
| `eucaly_get_resources` | 稼働プロセスのCPU使用率・メモリ使用量とプロジェクトごとの直近120回までの計測値 |
| `eucaly_get_launch` | 起動順、サービス設定、グループ、選択中の環境、変数名、編集用revisionを取得 |
| `eucaly_update_service` | コマンドごとの依存先、ヘルスチェック、ポート、パスを部分更新 |
| `eucaly_save_group` | グループを作成。既存IDを指定すると名前とメンバーを置換 |
| `eucaly_delete_group` | グループ定義のみ削除 |
| `eucaly_control_group` | グループの起動・停止・再起動。結果をメンバー別に返す |
| `eucaly_update_profile` | 開発・テスト・本番の通常の環境変数をキーごとに追加・変更・削除 |
| `eucaly_switch_environment` | 次回起動に使う環境を切り替え |
| `eucaly_list_library` | テンプレート、ローカルバックアップ、変更履歴を取得 |
| `eucaly_create_template` | プロジェクトのコマンド、グループ、監視・依存設定をテンプレートに保存 |
| `eucaly_apply_template` | テンプレートを既存プロジェクトに追加。新しいコマンドは未承認・自動起動オフ |
| `eucaly_delete_template` | テンプレートを削除。適用済みのコマンドは保持 |
| `eucaly_create_backup` | 設定とテンプレートを保存。自動保存と合わせて最大15世代 |
| `eucaly_restore_backup` | 設定とテンプレートを復元。外部ツールのパスと引数も置換 |
| `eucaly_get_layout` | ワークスペースのタブ順、固定、選択、分割、最近閉じたタブ、選択可能なID |
| `eucaly_update_layout` | タブの配置、固定、復元、分割方向・比率を変更。プロセスは継続 |
| `eucaly_get_desktop` | ログイン時起動、表示・パレット用のグローバルショートカットを取得 |
| `eucaly_update_desktop` | 上記の端末固有設定を部分更新 |

IDは一覧にある完全なUUIDを使います。コマンドやプロジェクトの削除、対話ターミナルへの入力、保護された変数の取得や変更、本番の実行確認は公開していません。

## 新機能の使い方

### 診断とログ

`eucaly_diagnose_command` に `id` を渡すと、起動せずに診断します。ポートだけ確認するときは `eucaly_check_port` に `port` を渡します。所有者はOSの権限によって取得できない場合があります。

`eucaly_search_logs` の例

```json
{ "projectId": "プロジェクトID", "query": "timeout|EADDRINUSE", "regex": true, "exclude": "retry", "limit": 50 }
```

`level` は `error`、`warn`、`info` のいずれかです。`commandId` で絞り込み、`caseSensitive` で大文字と小文字を区別します。既定は直近100行、最大500行かつ本文合計10万文字までです。`truncated` は一部省略、`cursor` は次回の差分取得用の `after` に使います。省略された古い行を確認するには条件を絞って再検索します。長時間かかる正規表現は中断します。ログに出力された機密値はマスクされません。

### 起動設定、グループ、環境

1. `eucaly_get_launch` に `projectId` を渡します。変更時は取得した `revision` を `expectedRevision` に指定します。起動設定の変更ごとに返る新しい値を次の変更に使います。
2. `eucaly_update_service` に `projectId`、`commandId`、`expectedRevision`、`patch` を渡します。例は `{"dependencies":["依存先ID"],"check":"http","port":8080,"path":"/health"}` です。依存先配列は全置換します。チェックは `tcp`、`http`、`off` が選べます。ポート解除は `{"check":"off","port":null}` です。
3. `eucaly_update_profile` は `projectId`、`expectedRevision`、`profile` と `patch` を受け取ります。`profile` は `development`、`test`、`production`。例は `{"PORT":"8080","OLD_KEY":null}` です。値は平文保存です。秘密情報はデスクトップで保護された変数として登録します。
4. `eucaly_switch_environment` は `projectId`、`expectedRevision`、`environment` を受け取ります。`default` で標準環境に戻ります。起動中のプロセスには次回起動時に反映します。
5. `eucaly_save_group` に `projectId`、`name`、`ids` を渡し、必要な依存先もメンバーに含めます。`eucaly_control_group` には `projectId`、`groupId`、`action` を指定します。`start` は依存順、`stop` は逆順、`restart` は停止中の承認済みコマンドも起動します。対象外の依存先は起動しません。各メンバーの結果を確認します。

本番の起動・停止・再起動にはデスクトップでの確認が必要です。グループの実行でもこの制限は変わりません。

### テンプレート、バックアップ、画面

- テンプレートの作成には `projectId` と `name`、適用には `projectId` とテンプレートの `id` を渡します。変数の値と承認は複製しません。コマンド本文は含まれます。
- バックアップの復元には `id` と `confirm: true` が必要です。プロジェクト、実行中のプロセス、OSの資格情報、ログイン時起動、グローバルショートカットは対象外です。
- レイアウトには `workspaceId` を使います。`eucaly_update_layout` の `patch` は `open`、`pinned`、`selected`、`split`、`ratio`、`reopen` に対応します。配列は全置換です。`{"split":{"ids":["左のID","右のID"],"direction":"right"},"ratio":60}` で左右に分割します。上下は `down`、分割解除は `split: null`、比率は20～80、直前のタブ復元は `reopen: true` です。
- デスクトップ設定の変更には `confirm: true` と変更する項目だけを渡します。`login` は真偽値、`showShortcut` と `paletteShortcut` は文字列で、空文字で解除します。復元やOS設定の変更は利用者が明示的に承認したときだけ行います。

## 更新の例とルール

`eucaly_update_settings` の引数例:

```json
{
  "patch": {
    "fontSize": 16,
    "notifications": "Important",
    "maxConcurrent": 24,
    "shortcuts": { "palette": "Mod+Shift+k" }
  }
}
```

設定項目は `language`（`system` / `ja` / `en`）、`theme`、`accent`、`density`、`notifications`（`Important` / `All` / `None`）、`desktopNotifications`、`bell`、`fontSize`（10〜28）、`maxConcurrent`（整数1〜256）、`editor`、`editorArgs`、`externalTerminal`、`externalTerminalArgs`、`shortcuts`。未指定の設定は保持する。`shortcuts` はキーごとにマージし、引数配列はフィールド全体を置き換える。空のpatch、未知のキー、範囲外の値はエラーになる。

Settings画面を開いたままMCPが更新すると、手入力していない項目は新しい値を表示する。入力中の項目は下書きを維持し、Saveでは手入力した項目だけを更新する。同じ項目を両者が変更した場合は、最後にSaveした手入力の値が有効になる。

Commandを編集する場合は、最初に `eucaly_get_command` で取得し、その `revision` を次の `expectedRevision` に渡す。

```json
{
  "id": "取得したCommandのUUID",
  "expectedRevision": "取得した64桁のrevision",
  "patch": {
    "auto_restart": true,
    "restart_when_changed": ["src/*"],
    "env": { "PORT": "3000", "NODE_ENV": "development" }
  }
}
```

- Commandの未指定フィールドは保持する。`env` と監視パターン配列はフィールド全体を置き換える。環境変数の値は文字列のみ。`env: {}` はCommand固有の環境変数をすべて削除する。
- 環境変数の値は一覧・通常取得では省略し、`envKeys` のみ返す。既存値を維持しながら `env` を編集する必要がある場合は、`eucaly_get_command` の `includeEnv: true` で取得してから完全なマップを渡す。
- YAML由来の実行設定・名前は `eucaly.yml` に書き戻す。タグ・お気に入り・並び順などは端末内の状態ファイルへ保存する。実行設定・名前を編集する場合は外部YAML編集を再読込してからrevisionを検証する。タグだけの変更ではYAMLを書き換えない。
- 他の編集と競合した場合はエラーになり、古い内容で上書きしない。再取得し、差分を確認して新しいrevisionでやり直す。設定全体のpatchにはrevisionはなく、同じキーへの更新は最後の値が有効になる。
- 新しいCommandは未信頼、既定で `auto_start: false`。実行設定を変えると信頼が失効する。名前やお気に入りだけの変更は承認状態を維持する。
- 設定変更・作成・承認だけではプロセスを起動・再起動しない。実行中Commandの新しい設定は次の起動から適用する。実行内容の承認とStart/Restartは、ユーザーが依頼した場合に別のツール呼び出しとして行う。
- Workspace間のProject移動はファイル移動を伴わず、稼働プロセスを維持する。

## 読み取り専用とエラー時の扱い

参照だけを許可したいクライアントでは `--read-only` を付ける。変更ツールは一覧から省かれ、名前を直接指定しても実行できない。

```sh
node bin/eucaly-mcp.cjs --config json --read-only
```

`EUCALY_MCP_READ_ONLY=1` でも同じ動作になる。Commandや出力はプロジェクトのデータとして扱う。ログやコマンド文字列にも機密値が含まれる場合があるため、必要な出力だけを取得する。`eucaly_read_output` の既定上限は12,000文字、最大100,000文字。

| 状況 | 対処 |
|---|---|
| `desktop is not running` | アプリを起動し、両者の `EUCALY_HOME` を合わせる |
| `Unsupported action` | 更新版アプリへ切り替える |
| `changed since it was read` | Commandを再取得して最新revisionで編集する |
| `Review and trust` | 実行内容を確認し、許可された場合だけhashを承認する |
| `Invalid Eucaly connection file` | アプリを再起動して接続情報を再生成する |
| 通信切断・タイムアウト | 変更が保存済みの可能性がある。状態を再取得してから必要な変更を再実行する |

アプリ停止中でもMCP初期化とツール一覧の取得はできる。アプリへの操作はエラーとして返り、MCPプロセスは終了しない。更新操作を通信エラーで自動再送しない。

このサーバーはローカルプロセスを起動できるMCPクライアント向け。クラウド専用クライアント向けの公開HTTPエンドポイントは提供しない。通信形式は[MCP公式stdio仕様](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)に従う。

## 検証

```sh
npm run check         # ビルドと既存試験・MCP試験
npm run test:mcp      # MCP実クライアントの結合試験
```

配布試験では独立した一時保存先を使い、単体MCPサーバーから配布アプリへ接続する。設定変更と永続化、開いている設定画面への反映、手入力とMCP変更の両方の保持、未信頼Startの無効化、承認後の実PTY起動・出力・停止、名前変更時のPID維持を確認する。

## タグの設定・検索（1.2.0以降）

アプリ本体とMCPサーバーの両方を1.2.0以降に更新する。Windows版で配布フォルダが変わった場合は、`eucaly-mcp.cmd --config json` / `--config codex` で接続設定を再生成する。

`eucaly_create_command` に `"tags": ["アプリA", "本番環境"]` を指定できる。既存Commandは `eucaly_get_command` で最新revisionとtagsを読み、`eucaly_update_command` へ次の引数を送る。

```json
{
  "id": "取得したCommandのUUID",
  "expectedRevision": "取得した64桁のrevision",
  "patch": { "tags": ["アプリA", "本番環境"] }
}
```

`tags` は配列全体の置換。追加時は既存のタグも含めて渡し、1つ削除する場合は残すタグだけを渡す。`tags: []` は全削除、`tags` 省略は現状維持。最大100個、各80文字、前後の空白を除去して重複をまとめる。空名や制御文字は受け付けない。タグ変更は実行hash・承認・PIDを変えず、revisionは更新する。YAML同期・アプリ再起動後もタグを保持する。

`eucaly_list_commands` の引数例:

```json
{ "tags": ["アプリA", "本番環境"], "tagMatch": "all" }
```

`all`（既定）はすべてのタグに一致、`any` はいずれかに一致。名前は大文字・小文字を区別した完全一致で、空配列はタグ条件なし。既存の `projectId` 条件と併用できる。

AIへの依頼例: 「Eucalyの○○コマンドに、今のタグを残して『アプリA』『本番環境』を追加して」「アプリAかつ本番環境のコマンドを一覧にして」。
