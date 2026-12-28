# Eucaly

Eucaly は、シェル、開発サーバー、ワーカー、ログをプロジェクトごとにまとめる Windows・macOS 向けデスクトップアプリです。[機能仕様書](docs/specification.md) に基づく非公式の独立実装です。

Tauri 2 / React / TypeScript / node-pty / xterm.js を使用します。Electron版は廃止し、このツリーにはTauri版だけを収めています。出力は実際のプロセスから取得し、コマンドや設定を外部サービスへ送信しません。

MCP連携を有効にした場合は、接続したAIクライアントへ要求された設定・Command・出力を返します。

## Tauri版

1.9.1 ではサイドバーの余白を詰め、プロジェクト名の横に件数をまとめました。実行中の項目がある場合は「実行中／合計」を表示します。

1.9.0 では [MCP の39ツール](docs/mcp.md) で、診断・ログとリソース・起動グループ・環境・バックアップ・レイアウトを扱えます。旧版の MCP を登録済みの場合は、新しい配布フォルダーで接続設定を再生成します。

1.8.0 では起動診断、ログの正規表現検索、保護された環境変数、本番確認、テンプレートと設定移行、トレイ操作を追加しました。[1.8.0 の使い方](docs/tauri.md#180-の主な変更)を参照してください。

1.7.0 ではタブや分割表示の復元、起動順とヘルスチェック、環境の切り替え、ダッシュボード、ライトテーマ、ログの書き出し、コンパクトモードを追加しました。[操作方法と設定の保存先](docs/tauri.md#170-の主な変更)を参照してください。

表示名は **Eucaly** に統一し、Windowsの通知領域・macOSのメニューバーに常駐する。×ボタンはウィンドウを隠し、コマンド・Terminal・MCPは継続する。1.3.1ではWindowsの最小化ボタンでもトレイに収納する。Windowsはアイコンを左クリックして復帰し、右クリックの **Eucaly を終了** で管理プロセスも停止する。

Rustがネイティブ機能とOSのWebViewを管理し、コマンド実行には同梱Node.jsを使う。UI・設定・PTY実行エンジン・タグ・CLI・MCPは旧Electron版から引き継いでおり、Electron・Chromiumは同梱しない。

1.4.0ではプロジェクト名をドラッグし、緑の挿入線へドロップして同じWorkspace内で並べ替えられる。順番は再起動後も保持し、実行中のコマンドやTerminalは継続する。`Alt+↑` / `Alt+↓` でも移動できる。

macOSアプリは `src-tauri/target/release/bundle/macos/Eucaly.app`、Windows 1.9.1 は `release/tauri/1.9.1/Eucaly-win32-x64/Eucaly.exe`。旧版を明示的に終了してから起動すると、同じ保存先の設定を読み込む。[Tauri版の起動・ビルド・MCP接続・検証記録](docs/tauri.md)を参照。

## 表示言語

**設定 → 表示言語 / Language** で「システム設定に従う」「日本語」「English」を選び、**設定を保存** で切り替えます。英語表示では **Settings → Language / 表示言語 → 日本語 → Save settings** の順です。

初期設定ではシステムの地域設定が日本語なら日本語、それ以外では英語を表示します。保存した言語は全ワークスペースに反映し、次回起動時にも引き継ぎます。コマンドやターミナルを起動したまま切り替えられます。既存の名前、タグ、コマンド、出力本文は保持します。

## 起動

ソースからの起動には Node.js 22.12 以降、Rust stable、各 OS の [Tauri ビルド環境](docs/tauri.md#ソースからビルド) が必要です。

```sh
npm ci
npm run tauri:dev     # 開発起動
npm run tauri:build   # アプリをビルド
npm run tauri:package # release/tauri/<version>/ に配布物を生成
```

Node.js 22.12 以降（検証環境: 25.2.1）、npm、Rust（rustup）が必要です。macOS は Xcode Command Line Tools も必要です。必要環境・Windows向けビルド・検証記録は [docs/tauri.md](docs/tauri.md) を参照してください。配布物は署名・公証なしです。

## 最初のプロジェクト

1. **Add your first project** でフォルダを追加します。
2. ルートに `eucaly.yml` があれば定義を読み込みます。初回は実行されません。
3. コマンドを選び **Review command → Trust this command** で実行内容を承認します。
4. **Start** で起動します。**New terminal** で通常の対話シェルも開けます。
5. **New command** で個人用コマンドを登録できます。個人用定義はプロジェクトのファイルに書き込みません。

試用には `examples/demo` をプロジェクトとして追加します。Web server / Worker / Environment はすべて自動起動を無効にしてあります。Web server は `http://127.0.0.1:4178` で待機します。Node.js がシェルの PATH に必要です。

YAML由来のコマンドを編集・削除すると `eucaly.yml` に反映します。実行中プロセスには次回再起動時に新設定が適用されます。外部変更で実行設定が変わると信頼を解除し、再承認を要求します。名前・タグ・お気に入り・並び順・Lesser used などはローカル状態に保持します（YAMLコマンドの名前変更だけはキーを更新）。

## 操作

- **Project** の概要またはプロジェクト名の右の **…** から、対象件数を確認して一括起動・停止・再起動。対話ターミナルは対象外。**すべて再起動** は停止中の承認済みコマンドも起動します。
- **Command** 行にポインターを合わせるか、キーボードでフォーカスすると、別のログを見たまま起動・停止・再起動できます。未承認の場合は **確認** で実行内容を確認します。
- 行の **…** または右クリックで編集・タグ変更・複製・お気に入り。複製は自動起動をオフにしたローカルの新規コマンドとして保存します。
- 左上のボタンでサイドバーの表示を切り替えます。境界をドラッグ、または境界にフォーカスして左右キーで幅を変更。ダブルクリックで幅を戻します。**PROJECTS** 横の矢印で一括展開・折りたたみができます。
- コマンド名の下にある実行内容を押すと作業フォルダや自動起動などの詳細を表示します。出力にローカルのHTTP/HTTPS URLがある場合は、最初に検出したホストとポートを表示します。リンクはパスやクエリを含めずに開きます。
- 同じWorkspaceで複数のプロセスを開くとタブが表示されます。**左右に分割** は左右、**上下に分割** は上下に2つの端末を並べます。選んだ端末に検索や操作が適用されます。**分割を解除** で分割を解除します。タブを閉じても実行は続きます。
- ターミナル右上の **ターミナルを最大化** でログを最大化し、**元の表示に戻す** で元の表示に戻します。
- プロジェクトの **実行グループ → 新規グループ** でコマンドの組み合わせに名前を付けて保存します。グループ名で編集・削除、**起動** と **停止** で一括操作します。サイドバーの絞り込みに関係なくグループ全体が対象です。ボタンには操作できる件数と非表示の対象件数が出ます。
- **ログ** で同じプロジェクトのコマンド出力を時系列で表示します。コマンド、本文、ERROR・WARNで絞り込み、**強調するキーワード** にカンマ区切りで指定した文字を強調します。出力元の名前を押すと端末へ移動します。**コピー** は絞り込んだ行をコピーします。
- **履歴** で開始日時、稼働時間、終了コード、再起動回数を確認します。再起動回数は通常起動でリセットされ、手動再起動・ファイル変更・自動再起動のたびに加算されます。対話ターミナルは統合ログ・実行履歴の対象外です。
- **Terminal**: シェルへ入力、vim等のTUI、通常選択・単語選択・行選択、右クリック、コピー・ペースト。
- **TUIでマウス操作** をクリックすると **テキスト選択中** に切り替わります。
- 出力を上へスクロールすると追従を止めます。**末尾へ移動** で末尾に復帰します。
- プロセス行のドラッグで並べ替え。編集画面の Sort order でも変更できます。星でお気に入りにできます。
- Workspace右のメニューで追加・名称変更・空Workspace削除・別ウィンドウ表示。
- **アクティビティ → ポート** は全Workspaceで管理中のプロセスと子プロセスのTCP待受ポートを表示します。ポート番号、プロジェクト、プロセス名、PIDで検索できます。HTTP用のURLを開くかコピーできます。WindowsのCPU使用率は計測開始後、2回目のサンプルから表示します。強制終了は所有しているプロセスのみ対象です。
- 設定で言語、通知、ベル、フォント、同時実行数、キーバインド、エディタ・外部ターミナルを設定できます。

ショートカット:

| 操作 | 既定 |
|---|---|
| Command palette / Quick jump | Cmd/Ctrl + K |
| Sidebar / Terminal フォーカス切替 | Ctrl + Backslash |
| 先頭から1〜9番のProject/Process | Cmd/Ctrl + 1〜9 |
| 出力検索 | Cmd/Ctrl + F |
| 選択コマンドStart/Stop、Projectのauto-start | Sidebar上で S |
| 一括起動 / 停止の対象を確認 | Sidebar上で A / P |
| 再起動 | Sidebar上で R |
| 出力Clear | Sidebar上で C |
| コピー | macOS: Cmd+C、他: Ctrl+Shift+C |

単一キー操作はSidebarにフォーカスがあるときだけ有効です。入力欄とTerminalへの通常文字入力を妨げません。ModはmacOSのCmd、他OSのCtrlを表します。

外部ツールの設定例:

- VS Code: executable に実際の `code` のパス、arguments に `["--goto", "{path}:{line}"]`
- macOS Terminal: executable `/usr/bin/open`、arguments `["-a", "Terminal", "{root}"]`

エディタ未設定のファイルリンクはFinder等でファイルを選択します。プロジェクト外のファイルリンクは開きません。URLはhttp/https/mailtoのみです。

## コマンドのタグ

1. ヘッダーのタグボタンか、コマンド行の **… → Edit tags** を開きます。サイドバーに表示するタグは2個までです。残りの件数を押すと全タグが開きます。
2. タグ名を入力して Enter または **Add tag** で追加します。左の丸で色を選び、右の×で削除します。**Save tags** で入力途中のタグも保存します。
3. タグを直接押すと絞り込みを切り替えます。サイドバーの **Filters** で **Match all tags**（AND）と **Match any tag**（OR）を切り替え、文字検索・稼働状態・お気に入りも組み合わせられます。
4. **Save filter** で現在の条件に名前をつけて保存します。保存した条件とタグの色はワークスペースごとに端末内で保持します。**Clear tags** はタグのみ、**Clear filters** は全条件を解除します。

タグはコマンドごとに最大100個、名前は最大80文字です。前後の空白と重複を除去し、名前の大文字・小文字は区別します。タグはYAML由来のコマンドも含めて端末内の状態ファイルに保存し、`eucaly.yml` には書き込みません。旧版のコマンドはタグなしで引き継ぎます。

タグ変更・絞り込みではプロセスを停止・再起動せず、承認状態も変えません。開いているTerminalは絞り込みの対象外でも表示を維持します。選択中の条件はWorkspaceごとに保持し、アプリの再起動時に解除します。

絞り込み中の一括操作は **Matching** が初期選択です。**Entire project** を選ぶと非表示のコマンドも含め、各ボタンに実際の対象件数と非表示の内訳が出ます。ショートカットとコマンドパレットも対象確認を開きます。CLIとアプリ起動時の自動起動には画面のフィルタは適用されません。

MCPからも `tags` 配列を設定でき、`eucaly_list_commands` でタグ検索できます。アプリ本体・MCPサーバーともに1.2.0以降を使います。

## CLI

`npm run build`（CLIとMCPサーバーのビルド）の後は `./bin/eucaly.cjs` を使えます。`npm link` で `eucaly` を PATH に登録することもできます（アプリは先に起動）。

```sh
./bin/eucaly.cjs --version
./bin/eucaly.cjs doctor --json
./bin/eucaly.cjs version
./bin/eucaly.cjs projects
./bin/eucaly.cjs projects add /absolute/project/path
./bin/eucaly.cjs processes list
./bin/eucaly.cjs processes review PROCESS_ID
./bin/eucaly.cjs processes trust PROCESS_ID REVIEW_HASH
./bin/eucaly.cjs processes start PROCESS_ID
./bin/eucaly.cjs commands restart-running PROJECT_ID
./bin/eucaly.cjs activity
./bin/eucaly.cjs notify "Build completed" "The local build has finished."
```

IDは一意の先頭部分、または一意の完全な名前でも指定できます。`--json` 対応。詳細は `./bin/eucaly.cjs --help`。

`--version` はCLI自身のバージョン、`version` は起動中アプリのバージョンです。通知はアプリの通知レベル設定に従います。

## MCPから設定を変更

1.1.0以降では、AIツールからアプリ設定、Workspace、Project、Commandを読み書きできます。Eucalyアプリを起動し、stdio MCPサーバーをAIクライアントに登録します。

```sh
node bin/eucaly-mcp.cjs --config json    # 汎用MCP接続設定を表示
node bin/eucaly-mcp.cjs --config codex   # Codex用TOMLを表示
```

設定は部分更新で、未指定項目を保持します。Command編集にはrevisionによる競合検出があり、実行内容の変更は信頼を解除します。作成・設定変更だけでは起動しません。`--read-only` では変更ツールを無効にできます。

[接続手順・39ツール・更新例・トラブルシューティング](docs/mcp.md)、[汎用JSON](examples/mcp/eucaly.mcp.json)、[Codex用TOML](examples/mcp/codex.toml)を参照してください。配布フォルダーでは同梱の `engine/eucaly-mcp.cjs` を `eucaly-node` で実行します。AIクライアントの設定は自動では変更しません。

## 状態と実行ルール

既定の保存先は `~/.eucaly`。`EUCALY_HOME` で変更できます。

- `state.json`: Workspace / Project / 実行グループ / ローカル定義 / 承認ハッシュ / 設定。環境変数を含むため共有しないでください。
- `history.json` にプロジェクトごとに直近200件の完了した実行と実行中の記録を保存します。コマンド名とID、実行時刻、PID、再起動の種類と回数、終了結果を含みます。
- 統合ログの本文はメモリ内のみで、各プロジェクトで最大1,500行、合計約52万文字まで、各行は先頭4,096文字まで保持します。端末の **Clear output** はそのコマンドの統合ログも消します。実行履歴は残ります。
- `sessions.json`: 稼働プロセスのPID・作成時刻。強制終了後のadopted追跡用。
- `connection.json`: ループバックAPIのポートとトークン。権限0600、正常終了時削除。

Auto-startはアプリ起動時、保存済みの承認済みコマンドに対して実行します。初回インポート・承認ボタン・設定変更だけでは即時起動しません。

Auto-restartは正常終了も含めた予期しない終了を対象にします。60秒内で10回再起動後に再度終了するとexhaustedで停止し、手動Startで解除します。明示的Stopとアプリ終了では再起動しません。

ファイル監視は最初のイベントから固定500ms、次段階でさらに固定500ms待ってから再起動します。続くイベントでタイマーを延長しません。起動時に存在する安全な監視ルートだけを登録し、パターンの変更は次の再起動で反映します。`*` はディレクトリ区切りにも一致します。広い `**` は依存パッケージまで監視するため、対象を絞ってください。

通常終了で管理プロセスを停止します。macOSはウィンドウを閉じてもアプリが稼働し、Cmd+Qで終了します。強制終了後に残ったプロセスはPIDと作成時刻が一致する場合だけadoptedとして表示します。所有PTYがないため入出力再接続・Stop・Restartはできません。adoptedの終了を検出するとexitedになります。OSを跨ぐ恒久セッション復元やサービスマネージャーの代替は保証しません。

出力はメモリ内で最大10,000行、raw出力は10MiBを超えたら7.5MiBへ縮小します。Terminalのリサイズ・画面切替・リロード時はシリアライズした画面状態と連番で同期します。画面の状態は最大履歴分を一括で取得し、ローカルでスクロールします。Clearは表示と保持履歴だけを消します。通常Startは現行実行の履歴を新しくし、RestartとAuto-restartは履歴とバナーを保持します。

## 検証と構成

```sh
npm run check             # TypeScript / CLI・MCPのビルド / 実PTYを含むバックエンド試験
npm run test:mcp          # ビルド後、実stdioクライアントでMCPの12件を検証
npm run tauri:test:engine # tauri:prepare で作った同梱エンジンの試験
npm run tauri:test:app    # ビルド済みmacOSアプリの試験
npm run tauri:test:mcp:windows # パッケージ化したWindows版で接続と再起動後の復元を確認
npm audit                 # 依存関係の監査
```

試験は一時フォルダと隔離したEUCALY_HOMEを使用します。Electronを起動する画面試験（`test:ui` / `test:tags` / `test:project-drag` / `test:package`）とElectron版のWindows配布（`package:win` / `verify:win-package`）は、Electron版の廃止に伴い削除しました。

- `src/main`: 実行エンジン。`manager.ts` がプロセスの起動と終了を管理し、起動設定は `launch-settings.ts`、ヘルスチェックは `health.ts`、資格情報は `protected-variables.ts`、設定の履歴とテンプレートは `library.ts` に分離
- `src/tauri`: 同梱Node.jsで動く実行エンジンのエントリ
- `src-tauri/src`: ウィンドウとIPCの入口は `main.rs`、実行エンジンの起動・通信・終了は `engine.rs`、トレイやOS設定は `desktop.rs`
- `src/renderer`: `useWorkspaceModel.tsx` が状態と操作をまとめ、`App.tsx` から `WorkspaceSidebar`、`MainPane`、`WorkspaceDialogs` に渡す
- `src/shared`: 型、入力の検証、起動順、ワークスペース内の検索、CLIとMCPが共用する `DesktopClient`
- `src/cli`: 外部CLI
- `src/mcp`: stdioサーバーと接続設定生成。`registry.ts` が入力検証と読み取り専用モードを管理し、ツールは `core-tools.ts`、`monitor-tools.ts`、`management-tools.ts` に分割
- `tests`: セキュリティ境界、ライフサイクル、履歴、監視、CLI・MCP試験
- `docs/specification.md`: 提供された仕様書のコピー
- `docs/tauri.md`: 現行のビルドと検証手順。`docs/implementation.md` は旧Electron版の記録
- `docs/mcp.md`: AIクライアントへの接続方法とMCP仕様

画面はTauriのCSPとcapabilityで制限しています（`src-tauri/tauri.conf.json` / `src-tauri/capabilities/main.json`）。CLI APIは127.0.0.1のみで待受し、Bearer認証、Origin拒否、Host検証、リクエストサイズ制限を適用します。

デスクトップ設定とレイアウトは `src/main/managed-ui.ts` で入力を検証し、1つのウィンドウで処理した結果を全ウィンドウに通知します。応答、資格情報の操作、本番実行の確認はデスクトップ内部の通信に限定しています。

Windows の MCP テストは通常の10件と実際の端末を使う2件に分けています。ConPTY の通信がテスト完了後も残る場合があるため、後者だけに Node の `--test-force-exit` を使います。全バックエンド試験には POSIX シェルを使うケースが含まれます。
