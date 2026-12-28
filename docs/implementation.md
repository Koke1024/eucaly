# 仕様対応・検証記録

> 注記: この文書はElectron版を対象にした検証記録である。Electron版は廃止し、このツリーからソース・スクリプト（`test:ui` / `test:tags` / `package:win` など）と `windows.md` を削除した。該当する記述は実施時点の記録として残している。現行のTauri版は [tauri.md](tauri.md) を参照。

検証日: 2026-10-29。実行環境: macOS 26系 / Apple Silicon、Node 25.2.1、Electron 45.1.0。以下は独立実装の動作であり、公式製品の内部実装やCLIとの完全互換を表すものではありません。

| 提供仕様の節 | 対応 | 主な実装・検証 |
|---|---|---|
| 1 基本概念 | 実装 | Workspace / Project / Command / Terminal / Runtimeを分離 |
| 2.1 登録・編集・整理 | 実装 | CRUD、env、cwd、お気に入り、Lesser used、D&D並べ替え、YAMLとローカル定義 |
| 2.2 ライフサイクル | 実装・実PTY試験 | 停止完了後のRestart、最新設定・PTYサイズ、ClearでPID維持、adopted制限 |
| 2.3 一括操作 | 実装・実PTY試験 | 5操作、信頼済みCommandに限定、Terminalを除外、各結果を報告 |
| 2.4 Auto-start | 実装・実PTY試験 | YAML既定true。保存済みの承認済み定義だけアプリ起動時に開始 |
| 2.5 Auto-restart | 実装・実PTY試験 | 正常終了を含む終了、明示Stop抑止、バナー、出力保持、60秒10回上限 |
| 2.6 File watch | 実装・実PTY試験 | 安全な既存ルート、slashを跨ぐstar、二段固定500ms、稼働時のみ |
| 3 YAML | 実装・試験 | 全キー、デフォルト、文字列env、重複キー、型エラー、1MiB、空設定、symlink境界 |
| 3.3 同期 | 実装・試験 | 外部変更の監視・再読込・UIエラー、実行中プロセスは維持、変更による信頼失効 |
| 4.1 Terminal | 実装・画面試験 | node-ptyの実シェル、xterm.js共通エンジン、対話入力、vimの代替画面 |
| 4.2 履歴・追従 | 実装・試験 | 10,000行、raw10MiB→7.5MiB、UTF-8境界、スクロール追従、Clear |
| 4.3 選択・コピー・マウス | 実装 | xtermの選択、単語/行選択、OS別コピー、右クリック、マウス所有切替 |
| 4.4 レンダリング | xterm.jsで実装 | SGR、indexed/true color、HiDPI、cursor、alternate screen、bracketed paste、OSCリンク/タイトル |
| 4.5 検索・リンク・連携 | 実装・検索画面試験 | 出力検索、URL、プロジェクト内ファイルパス、editor/terminal引数設定 |
| 4.6 再接続 | 実装・画面試験 | headless terminalのserialize snapshot + 出力連番、100ms resize debounce。履歴は上限まで一括取得しローカルスクロール |
| 5 Sidebar / Workspace | 実装・画面試験 | フィルタ、折畳み、星、順序、状態、CPU/メモリ、Workspace管理、別ウィンドウ。切替で停止しない |
| 6 Activity | 実装・実画面試験 | 全Workspace、親子ツリー/list、PID/CPU/RSS/listen ports、所有プロセスのKill |
| 7 キーボード / Palette | 実装・画面試験 | Palette/Quick jump、フォーカス切替、数字ジャンプ、単一キー操作、設定変更 |
| 8 通知 | 実装・方針試験 | アプリ内履歴/Toast、バックグラウンド時ネイティブ通知、3レベル、CLI notify、Bell |
| 9 Trust | 実装・試験 | 内容ハッシュ単位、review時ハッシュ照合、起動直前再検証、batch skip、path confinement |
| 10 CLI | 実装・接続試験 | doctor、二種version、Project/Process CRUDと操作、Command batch、Activity、JSON |
| 11 非機能 | 実装・一部環境検証 | 履歴/サイズ/同時実行制限、停止時の子プロセス終了、プロセス識別と復旧記録 |
| 12 ユースケース | 対応 | examples/demoでWeb server / Worker / 単発コマンドを提供 |
| 13 未確認事項 | 保証対象外 | 専用SSHブックマーク、任意ペイン分割、全OSシャットダウン後の復帰などは追加しない |

## 自動試験

バックエンド31件（既存20件、MCP8件、タグ3件）:

1. ループバック認証・Origin拒否・0600 discovery・CLI doctor / offline version
2. YAML既定値・空ファイル・env型・重複キー・サイズ上限
3. cwdの相対/絶対/実パス、プロジェクト外・symlink拒否
4. globの安全性、存在しないroot、slashを跨ぐstar
5. 信頼ハッシュに実行設定を含め、env順序を正規化
6. 未信頼の単独/一括実行禁止、外部編集の信頼失効
7. 実PTYの入出力・サイズ・snapshot・Clear・最新設定でRestart
8. 正常終了のauto-restart、10回上限、Stopで抑止
9. 一括操作からTerminal除外、ローカル定義の永続化
10. 二段固定500msのファイル監視再起動と停止後の無効化
11. SIGTERMを無視する子を含むプロセスツリー停止
12. 作成時刻でadoptedを識別し、Stop/Restartを拒否
13. YAML編集でコメントを保持しローカル状態を書き込まない
14. Important / All / Noneの通知制御
15. 同時Startの実行数制限・重複PTY防止
16. 非同期起動準備中の設定変更を再検証
17. アプリ再起動時に承認済みauto-startだけ開始
18. snapshotの色・代替画面・カーソル・連番
19. raw10MiB→7.5MiB、10,000行、Clear
20. UTF-8の途中で切断しない
21. 実stdio MCP初期化・スキーマ・設定部分更新・入力検証・状態イベント
22. Command部分更新・古いrevision拒否・明示的承認・実PTY出力・env省略
23. 未同期の外部YAML編集の競合検出とコメント保持
24. Workspace/Project編集で稼働PIDを維持
25. 読み取り専用MCPでは変更ツールを非公開にし、直接呼び出しも拒否
26. アプリ停止中のツール一覧・操作エラー、起動後および接続情報更新後の再接続
27. JSON/TOML接続設定生成、単体配布時のパス、認証情報を含まないこと、不正discovery拒否

画面試験は、一時プロジェクト追加 → 未承認Start禁止 → Review → Start → 出力検索 → 別プロセスへ切替 → PID維持 → Clear → Restart → 対話Terminal → vim → Activity → Settings → Palette → renderer再読込 → Workspace切替 → Command一括停止の順で実施します。JavaScript例外がないことも確認します。

追加したタグ試験:

28. 実stdio MCPでタグ作成・全置換・全削除・AND/OR・完全一致・入力検証
29. 旧版state.jsonにタグ配列を追加し、実行設定と承認・アプリ設定を保持
30. 日本語・空白・句読点のタグ、前後空白除去・重複排除・不正入力拒否
31. YAMLコマンドのタグ編集で未承認状態・承認済み状態・PID・ファイル内容を保持、同期・保存後も維持、競合検出

タグ画面試験 `npm run test:tags`: 日本語入力の確定Enterガード、重複追加、入力途中のタグ保存、新規作成・削除、AND/ORと文字検索の組み合わせ、0件表示と解除、Workspaceごとの条件、MCP更新の画面反映、同時に変更された他の項目の保持、実PID・承認・YAML維持、アプリ本体の再起動後のタグ保存。画像は `artifacts/05-command-tags.png`。

## 運用上の境界

- macOS上でビルド・動作確認済み。Windows x64はZIP生成と配布構成の検証済み、実機起動試験は未実施。Linux / WSLの実機・配布検証は未実施。WindowsのCPUは取得未対応のため0表示。ポートは権限やlsofの有無に依存します。
- OSネイティブ通知の表示はOSの通知許可にも依存します。今回の自動試験は通知ポリシーとアプリ内経路を対象とします。
- Kitty拡張キーボード・画像転送プロトコルの完全互換は保証しません。提供仕様もこれらの一律保証を要求していません。
- xtermのブラウザ表示とheadless snapshotを利用します。通常スクロール位置はライブ追記時に保持し、プロセス選択/再接続では最新末尾を表示します。履歴用の追加APIページ取得は不要な構成です。
- cwdは実在ディレクトリである必要があります。存在しないcwdは設定の同期エラーとして表示します。
- アプリ終了後のサービス常駐・永続ログ保管は対象外。adoptedからPTY入出力を再構成する機能はありません。
- この実装のCLI書式はREADME/--helpを正とし、仕様にリンクされた公式CLIの未記載オプションとの互換は主張しません。
- 配布アプリはローカル利用向けの未公証ビルドです。正式配布する場合は対象OSでの検証と署名・公証が必要です。

## 最終結果

- `npm run check`: ビルド成功、31試験成功、失敗0。
- `npm run test:ui`: Electron実画面試験成功、renderer例外0。
- `npm run test:tags`: タグの実画面・実stdio MCP・アプリ再起動試験成功。
- 配布試験: `.app` と単体MCPサーバーを隔離環境で起動し、設定の永続化・開いた画面への反映・手入力との共存・承認後のネイティブPTY入出力・PIDを維持する名称変更・停止を確認。
- `npm audit` / `npm audit --omit=dev`: 既知の脆弱性検出0件。
- 配布時はnode-ptyのディレクトリ全体をASARから展開し、macOSのspawn-helperを含めて同梱。開発起動だけでなく配布状態でも確認。
- `artifacts/01-welcome.png` / `02-terminal.png` / `03-activity.png` は実行画面の記録。
- `artifacts/04-mcp-settings.png` はMCPで更新した設定の画面記録。

## 追加要件: AIツールからの設定変更

バージョン1.1.0でstdio MCPサーバーを追加。アプリ設定・Workspace・Project・Commandの取得と更新、明示的な承認・実行、出力取得の17ツールを提供。既存の認証付きループバックAPIを介して変更する。接続設定の生成と読み取り専用モードを備え、トークンをAIクライアントの設定に保存しない。詳しい接続方法は [mcp.md](mcp.md) を参照。

## 追加要件: Windows配布物

`npm run package:win` でWindows x64向けの実行フォルダとZIP、SHA-256を生成する。node-ptyのWindowsプリビルドだけを選択し、ライブラリ全体をASAR外へ展開。Workerと補助プロセスを実パスから解決する。Windowsのバックグラウンド集計コマンドはコンソールを表示せずに実行する。

配布構成検証ではElectronと7個のネイティブファイルのPE/CPU種別、Node-APIエクスポート、DLLと補助ファイルを確認。Windows上でのMCP・Command・Terminal試験は `Verify-Windows.cmd` として同梱。Windows実機での実行結果は取得していない。現行のWindows版については [Tauri版の検証記録](tauri.md) を参照。

## 追加要件: コマンドの複数タグ

1.2.0で自由入力タグを追加。Tags入力欄・既存タグ候補・削除、サイドバーとProject一覧のAND/ORフィルタ、文字検索との併用に対応。タグはローカル状態として最大100個・各80文字で保存する。旧版のコマンドは空配列へ移行し、YAML同期でも保持する。タグだけの編集は実行hash・承認・PIDを変えない。MCPの作成・更新・取得はtagsを扱い、一覧はtags/tagMatchで検索できる。

画面の一括操作ではフィルタ一致分を初期選択とし、全体を明示的に選択できる。対象判定は画面とエンジンで共有し、`commands.batch` の `ids` に対象IDを渡す。空配列は0件、指定プロジェクト外のIDやTerminalの混入は実行前に拒否する。CLIと起動時の自動実行は従来どおりID指定なしで動作する。

Windows同梱の `Verify-Windows.cmd` にもタグ保存・AND/OR検索・PID維持の検証を追加した。Windows上での実行は未実施。
