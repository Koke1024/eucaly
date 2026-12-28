# Eucaly 1.9.1

旧Electron版から引き継いだReact UI・コマンド実行エンジン・MCPを、Tauri 2のデスクトップアプリとして提供する（Electron版は廃止し、ソースからも削除した）。ウィンドウはOSのWebViewを使用し、Rustがウィンドウ、クリップボード、フォルダ選択、外部リンク、通知、実行エンジンの生存期間を管理する。

実行エンジンは同梱Node.js 24.22.2で動く別プロセス。PTY、監視、承認、出力履歴の処理は既存実装を共有する。Electron・Chromiumは同梱しない。純Rustへの全面書き換えではない。利用者によるNode.jsのインストールは不要だが、登録するコマンド自身が必要とする実行環境は別途必要。

## 1.9.1 の主な変更

サイドバーの行間を詰め、プロジェクト名の横にコマンドとターミナルの合計件数をまとめました。実行中の項目があれば「実行中／合計」、絞り込み中は検索に一致する項目だけを集計します。通常のコマンドだけのプロジェクトは、見出しを省いてコマンドを直接表示します。

## 1.9.0 の主な変更

MCP は通常39ツール、読み取り専用16ツールです。起動診断・ポート確認、ログ・実行履歴・リソース、グループと依存設定、環境プロファイル、テンプレートとバックアップ、タブとデスクトップ設定を追加しました。

アプリと同じフォルダーの `eucaly-mcp.cmd --config codex` または `eucaly-mcp.cmd --config json` で接続設定を生成し、AIクライアントの旧版の登録を更新します。配布版の詳しい手順と全ツールの一覧は同梱の `MCP.md` にあります。

保護された変数の値はMCPから取得できません。コマンド自身がログに書いた文字列はそのまま出力されます。本番の起動・停止・再起動にはデスクトップでの確認が必要です。グループ実行も同じ制限に従います。

## 1.8.0 の主な変更

### 操作と表示

- コマンドパレットは部分一致とあいまい検索に対応します。「最近使用」と「使用頻度順」を切り替えられます。利用履歴はワークスペース単位で端末に保存します。
- プロジェクト名の右のピンで上部に固定します。固定したものと通常のものはそれぞれの範囲内で並べ替えます。コマンドはドラッグまたは `Alt+↑` と `Alt+↓` で移動できます。お気に入りへのドラッグはお気に入り設定も変更します。
- コマンドの右クリックメニューは `Shift+F10` でも開きます。再起動、統合ログ、複製、起動診断、保護された環境変数にアクセスできます。長い名前はフォーカス時に折り返します。
- タブの右クリックメニューまたはコマンドパレットで、閉じたタブを復元したり、固定タブを残して他のタブを閉じたりできます。直前のタブの復元は `Ctrl+Shift+T` です。タブを閉じてもプロセスは停止しません。
- 「設定 → 外観 → 表示密度」でコンパクト・標準・ゆったりを選択します。

### 起動診断とログ

- 「起動診断」で、依存関係ツリー、作業フォルダー、実行ファイル、失敗した場合の終了コードと直近の出力、原因候補を確認できます。シェル内で解決される名前は判定できないことがあります。
- 停止中のコマンドにローカルポートを指定している場合は、使用状況も確認します。取得可能な場合に限り、使用プロセスの名前と PID、管理中のプロジェクトを表示します。
- ヘルスチェックは直近60回の応答時間と結果、失敗回数、最終成功時刻をアプリ終了まで保持します。スリープなどで計測間隔が12秒を超えた場合とネットワーク復帰時は、動作状態の確認と端末の再接続を行います。
- 統合ログの「.*」は正規表現、「Aa」は大文字・小文字の区別です。「除外」も同じ検索条件に従います。時間のかかる正規表現は中断します。書き出しには表示中の条件を適用します。

### 保護された変数と本番環境

- コマンドのメニューから「保護された環境変数」を開きます。値は Windows 資格情報マネージャーまたは macOS キーチェーンに保存します。対象のコマンドの次回起動時に、選択中の環境にかかわらず渡します。取得に失敗した場合は起動を中止します。
- 通常の環境変数と YAML の値は従来どおり平文です。既存の値を移行する場合は、同名の平文の設定を先に削除します。子プロセスやコマンド自身が出力した値はマスクしません。コマンド削除時には対応する保護された値も削除します。
- 本番環境の起動、再起動、停止はデスクトップで確認します。本番では自動起動と自動再起動が無効になり、トレイ操作でも確認画面を開きます。アプリの終了操作では従来どおり管理中のプロセスも停止します。

### データ管理

- 「設定 → 一般 → データ管理」またはコマンドパレットから開きます。設定とテンプレートを変更する前に、最大15世代をローカルに保存します。変更履歴は直近200件です。コマンドの削除履歴からコマンド本体を復元する機能はありません。
- 設定とテンプレートを JSON で移行できます。復元・読み込みでこの2項目は置き換わります。プロジェクト、実行中のプロセス、OS の資格情報、ログイン時起動、グローバルショートカットは対象外です。外部ツールのパスと引数を含むため、信頼できる設定ファイルを選びます。
- プロジェクト概要の「テンプレート」から、コマンド、グループ、依存関係、監視設定を保存して別のプロジェクトへ追加できます。追加したコマンドは未承認・自動起動オフです。環境変数は含みません。コマンド文字列そのものに含めた情報は残るため、共有前に内容を確認してください。

### デスクトップ連携

- トレイの「コマンド」から起動・停止を選びます。未承認の起動などは無効です。依存先を追加起動する場合はアプリ内の確認画面を開きます。
- 「設定 → デスクトップ」でログイン時起動と、アプリ表示・コマンドパレット用のグローバルショートカットを設定します。ショートカットの例は `Ctrl+Alt+E` です。空欄で無効に戻ります。
- コンパクトモードのピンで手前に固定します。通常表示に戻すと解除します。
- アプリ内の通知タイトルから該当コマンドに移動できます。OS の通知からの移動はクリックイベントがアプリに届く場合に有効です。Windows では通知の表示中にクリックします。

## 1.7.0 の主な変更

### 作業画面

- 選択中の項目、タブの順番と固定、2画面の配置と比率をワークスペースごとに復元します。コマンドの実行状態は自動起動の設定に従います。
- タブはドラッグまたは `Alt+←` と `Alt+→` で並べ替えます。固定タブは左側にまとまり、固定を解除すると閉じられます。分割線はドラッグまたは矢印キーで調整し、ダブルクリックで等分に戻します。
- 通知は一覧を開くと既読になります。個別または一括で削除できます。コマンド固有の環境変数とファイル監視は編集画面の「詳細設定」にあります。

### 起動設定

- プロジェクト上部のスライダーのボタンか、コマンドのメニューから「起動設定」を開きます。「起動順とヘルスチェック」で対象のコマンドと先に起動するコマンドを指定します。たとえば API に DB、Web に API を指定すると、DB → API → Web の順に起動します。
- 単体起動では停止中の依存先を含む順番を確認してから起動します。グループ、絞り込み、自動起動は選択範囲外の依存先を起動しません。必要な依存先も対象に含めるか、先に起動します。未承認のコマンドは引き続き承認が必要です。
- 依存先にヘルスチェックを指定した場合、TCP 接続または HTTP GET の成功（200〜399）を最大約8秒待ちます。チェック先はローカルホストのみで、リダイレクトは追跡しません。起動時に指定ポート、`--port`、環境変数 `PORT` の順に待受ポートを判定し、使用中なら起動を止めます。ポート欄は監視用で、コマンドの引数は変更しません。
- 「環境変数」で標準・開発・テスト・本番を切り替えます。選択した環境の変数は、自動起動を含む次回のコマンド起動時に同名の変数を上書きします。対話ターミナルは対象外です。変数は端末の `state.json` に平文で保存します。秘密情報の保管には使用しないでください。
- 新規コマンド画面で、プロジェクト直下の `package.json` の scripts から入力候補を選べます。npm、pnpm、Yarn、Bun に対応します。選択時に実行はしません。

### 監視とログ

- ダッシュボードには全ワークスペースのプロジェクトが並びます。CPU とメモリのグラフは全体・プロジェクト別で切り替えます。約2.5秒ごとに直近120回分をメモリ上に保持します。Windows の CPU 使用率は1コアを100%として、前回との差から求めます。
- サイドバーとタブの赤い数字は統合ログに残っている未確認のエラー行数です。対象の端末を選択し、ウィンドウが手前になると確認済みになります。
- 統合ログの「書き出し」で、現在のフィルターに一致する行をテキストまたは JSON 形式で保存します。`src/app.ts:42:8` などのリンクは「設定 → 外部ツール」のエディターにプロジェクト内のファイルと行番号を渡します。エディター引数の例は `["--goto", "{path}:{line}"]` です。未設定の場合は OS の関連付けで開きます。
- 「設定 → 外観」でライト・ダークとアクセントカラーを選びます。ターミナル本体は暗い背景を維持します。右上のコンパクトモードで稼働中の一覧を小さく表示し、項目の選択、「通常表示に戻す」または Esc で戻ります。

## 1.6.0 の表示言語

**設定 → 表示言語 / Language** で「システム設定に従う」「日本語」「English」から選び、**設定を保存** で切り替えます。英語の画面からは **Settings → Language / 表示言語 → 日本語 → Save settings** の順です。

- 初期値は「システム設定に従う」です。システムの地域設定が日本語なら日本語、それ以外では英語を表示します。以前の設定に言語の項目がない場合も同じです。
- 表示言語は全ワークスペース共通です。実行中のコマンドを停止せずに、開いている各ウィンドウ、トレイメニュー、以降のアプリ通知に反映します。
- 既存のワークスペース名、プロジェクト名、コマンド名、タグ、実行内容、端末の出力は書き換えません。外部ツールやOSから受け取ったエラーは原文が残る場合があります。
- 統合ログは ERROR・WARN に加え、「エラー」「失敗」「例外」「警告」を含む行も色分けします。

設定は既存の保存先の `state.json` に格納します。言語設定のキーは `settings.language`、値は `system`、`ja`、`en` です。

## 1.5.0 の作業画面と監視

- **タブと分割表示**　同じWorkspaceで2つ目のプロセスを選ぶとタブが表示されます。端末やタブ列の **Split right** で左右、**Split down** で上下に2画面を並べます。片方を選ぶと操作対象が切り替わります。**Single pane** で分割を解除します。タブを閉じてもコマンドは動き続けます。
- **実行グループ**　プロジェクト概要の **Run groups → New group** でコマンドを選びます。グループ名で編集・削除します。**Start** と **Stop** はフィルターで隠れたメンバーも対象にし、対象の件数を表示します。未承認のコマンドは起動できません。
- **ポート**　**Activity monitor → Ports** で管理中のTCP待受ポートを検索します。プロジェクト名やPIDでも絞り込めます。URLはHTTPを基本に、端末で検出したHTTPSや443番ポートを反映します。Web以外のサービスも一覧に含まれます。
- **統合ログ**　プロジェクトの **Logs** で各コマンドの出力を受信順に表示します。エラーは赤、警告は黄、カンマ区切りの指定語は緑です。出力元、検索文字列、重要度で絞り込み、**Copy** で該当行をコピーします。端末の **Clear output** はそのコマンドの統合ログも消します。
- **実行履歴**　**History** は開始日時、稼働時間、終了コード、再起動回数を表示します。通常起動で回数がリセットされ、手動・ファイル変更・自動の各再起動で加算されます。終了を確認できなかった記録は **interrupted** と表示します。

統合ログと実行履歴はプロジェクト単位で、対話ターミナルを除きます。ログはメモリ内に最大1,500行、合計約52万文字、各行4,096文字まで保持します。終了済みの最新200件と実行中の記録を `history.json` に保存します。記録にはコマンド名を含み、実行文字列、環境変数、出力本文は含めません。プロジェクトの削除時にその履歴も消えます。

## 1.4.0: プロジェクトのドラッグ並べ替え

サイドバーのプロジェクト名または左側の点の部分をドラッグし、移動先に出る緑の線へドロップすると、同じWorkspace内で順序を変更できる。上方向・下方向・末尾への移動、折りたたみ中、検索やタグによる絞り込み中にも対応する。並び順は再起動後も保持し、同じWorkspaceを開いた別ウィンドウにも反映する。

キーボードではプロジェクト名へフォーカスして `Alt+↑` / `Alt+↓` で移動できる。ドラッグ中の `Esc` はキャンセル。Workspace間の移動は従来どおりProject settingsのWorkspaceで変更する。

順番の変更はアプリ内の表示順だけを保存する。実フォルダ・YAML・実行中のCommand/Terminal・承認状態は変更しない。古い設定ファイルのプロジェクト配列をそのまま利用するため、更新直後も従来の順番を引き継ぐ。

## 1.3.1: Windowsの最小化でタスクトレイへ収納

Windowsでは×ボタンに加えて、最小化ボタンでもウィンドウを隠してタスクトレイへ収納する。収納したウィンドウのタスクバーボタンは非表示になり、Command・Terminal・MCPは動作を続ける。通知領域のEucalyアイコンを左クリックすると、すべてのWorkspaceウィンドウを最小化解除して再表示する。右クリックの **Eucaly を終了** で完全終了する。

アイコンが見えない場合は、Windowsの通知領域の「隠れているインジケーター」を開く。更新は旧版のトレイメニューから明示的に終了し、新版の配布フォルダーから `Eucaly.exe` を起動する。×や最小化だけでは旧版は終了しない。

## 1.3.0: 表示名とタスクトレイ

ウィンドウタイトル、アプリ名、設定画面、終了メニューの表示を **Eucaly** に統一。Windows配布物は `Eucaly.exe`、macOSは `Eucaly.app`。保存先とアプリ識別子は維持し、既存の設定を引き継ぐ。

- Windowsではタスクバーの通知領域（タスクトレイ）に常駐する。アイコンを左クリックするとウィンドウを表示し、右クリックするとメニューを開く。OS設定によっては隠れたアイコンの中に表示される。
- macOSではメニューバーのアイコンから同じメニューを開く。
- **Eucaly を表示**: 開いていたすべてのWorkspaceウィンドウを再表示し、最小化も解除する。
- **ウィンドウを隠す**: すべてのWorkspaceウィンドウを隠す。
- 各ウィンドウの×ボタンはそのウィンドウを隠す。Command・Terminal・MCPは稼働したままで、表示を戻すと選択・出力・編集途中の内容を引き継ぐ。
- **Eucaly を終了**: 所有するCommand・Terminalと子プロセスを停止し、API・実行エンジン・アプリを終了する。macOSのCmd+Qも同じ終了処理を使う。
- macOSの最小化ボタンは従来どおり最小化する。Windowsでは1.3.1からトレイへ収納する。OSログイン時の自動起動は追加していない。

更新時は旧アプリを明示的に終了してから、新しい配布フォルダのアプリを起動する。MCPのファイル位置が変わる場合は接続設定を再生成する。

## 1.2.2の修正

設定の歯車アイコンを対称な6歯のSVGに修正。Settings画面に実行中のアプリ名とバージョンを表示し、旧版を開いている状態を判別できるようにした。見切れ修正は1.2.1から引き継いでいる。

更新後は新しい配布フォルダのアプリを起動し、「設定」の先頭が `Eucaly 1.9.1` であることを確認する。Dockやタスクバーに登録した旧版を起動すると、旧版のまま動作する。

## 1.2.1の修正

ターミナル最下行と右端が切れる問題を修正。行数・桁数を計算する親要素の内側に余白があったため、FitAddonが実際の描画領域より大きいサイズを使用していた。余白をmarginへ移して見た目を保ち、描画可能なサイズと計算を一致させた。設定ファイルや接続定義の形式は変更していない。

更新時は接続作業を終えて旧アプリを終了し、新しいフォルダのアプリを起動する。保存済み設定・タグ・承認は同じ `~/.eucaly` から読み込む。

## 起動・設定の引き継ぎ

- macOS: 13.5以降・Apple Silicon向け。配布フォルダの `Eucaly.app` を起動する。同梱Nodeの最低対応OSに合わせた条件。
- Windows: ポータブル版の `Eucaly.exe` を起動する。OSにMicrosoft Edge WebView2 Runtimeが必要。TauriのNSISインストーラーは不足時にRuntimeを取得する設定。
- Windows 1.9.1 はフォルダー形式です。`Eucaly.exe`、`engine`、`eucaly-node.exe` は同じフォルダーに置きます。
- 既定の保存先は旧Electron版と同じ `~/.eucaly`（Windowsでは `%USERPROFILE%\.eucaly`）。Workspace、Project、Command、タグ、設定、承認状態を読み込む。
- 旧版を終了してから起動する。通常終了時に管理プロセスも停止する。既存の履歴やPTY接続をアプリ間で移譲する機能はない。
- 別々に試す場合は異なる `EUCALY_HOME` を指定する。Tauri版は同じ保存先を使う既存アプリが稼働していると起動を拒否する。
- 配布物は未署名・未公証。macOS実機とWindows実機の検証範囲は下の検証記録を参照。

## 機能

Workspace/Project管理、YAML同期、Command登録・編集、複数タグとAND/OR検索、お気に入り・並び替え、起動・停止・再起動、一括操作、auto-start、auto-restart、ファイル監視、承認、対話ターミナル、xtermの検索・色・alternate screen、出力のsnapshot/Clear、Activity、設定、通知、ショートカット、複数ウィンドウ、CLI、39種類のMCPツールを共有する。

画面の **Add tags / Edit tags** でタグを編集し、**Filter by tags** で絞り込む。タグ変更は実行中のPID・承認を変えない。Batch操作はフィルタで隠れたコマンドも対象。

## MCP・CLI

アプリを起動してから、配布フォルダで次を実行する。

Windowsのコマンドプロンプト:

```bat
eucaly.cmd doctor --json
eucaly-mcp.cmd --version
eucaly-mcp.cmd --config json > eucaly.mcp.json
eucaly-mcp.cmd --config codex > eucaly.codex.toml
```

macOSのターミナル:

```sh
./eucaly doctor --json
./eucaly-mcp --version
./eucaly-mcp --config json > eucaly.mcp.json
./eucaly-mcp --config codex > eucaly.codex.toml
```

生成内容でAIクライアントの既存eucaly接続設定を更新し、AIクライアントを再起動する。Tauri版では同梱の `eucaly-node` と `engine/eucaly-mcp.cjs` が接続先になる。旧Electron版の `Eucaly.exe` を使う設定をそのまま流用しない。ポート・トークンは自動検出する。独自の `EUCALY_HOME` を使う場合はアプリとMCPを一致させる。参照専用の場合は設定生成時に `--read-only` を追加する。

タグは `eucaly_create_command` / `eucaly_update_command` の `tags` 配列で指定する。更新時は `eucaly_get_command` のrevisionが必要。`eucaly_list_commands` に `tags` と `tagMatch: "all" | "any"` を指定すると検索できる。

## ソースからビルド

Node.js 22.12以降とRust stable、OSのTauriビルド要件が必要。WindowsはMSVC C++ Build Tools、macOSはXcode Command Line Toolsが必要。この版のランタイム準備・ポータブル配布はmacOS/Windowsを対象とし、Linuxは未対応。

```sh
npm ci
npm run tauri:dev
```

配布物を作成:

```sh
npm run tauri:build
npm run tauri:package
```

ビルドは `src-tauri/target/release/bundle/`、フォルダー版は `release/tauri/1.9.1/` に出力する。既定ではフォルダーだけを作成する。ZIP も必要な場合に限り `npm run tauri:package -- --zip` を指定する。macOS/Windowsの対象OS上で実行する。`tauri:prepare` は公式NodeアーカイブのSHA-256を検証し、対象CPUのPTYを選び、実行エンジン・MCP・CLI・画面を生成する。`Cargo.lock` と `package-lock.json` を含めて再現する。

```sh
npm run check
npm run tauri:test:engine
npm run tauri:test:app
```

`check` は型検査・共通バックエンドのテスト。`tauri:test:engine` は同梱NodeとネイティブPTY、Rustホスト用stdio、39 MCPツール、タグ、承認、入力・出力・resize/snapshot、同時起動拒否、ホストのpipe切断時の終了処理を独立した一時保存先で確認する。`tauri:test:app` はmacOSの実際の `.app` を起動し、MCP接続・PTY・設定保存と終了時の後処理を確認する。

Windows版をパッケージ化した後、`npm run tauri:test:mcp:windows` で独立した一時プロファイルを起動し、MCPからの診断、起動設定、ログ検索、バックアップ、デスクトップ設定とレイアウトの再起動後の復元を検証する。

macOSの実WebView内で画面操作を再現する試験:

```sh
node scripts/tauri.mjs build --features smoke-test --bundles app
EUCALY_NATIVE_UI_TEST=1 node scripts/tauri-app-test.mjs
node scripts/tauri.mjs build --bundles app
```

試験専用IPCとJavaScriptは `smoke-test` feature指定時だけ組み込む。最後に通常ビルドへ戻す。パッケージ処理も試験用バイナリを検出した場合は拒否する。結果は `artifacts/tauri-native-report.json` に記録する。

プロジェクトのドラッグ操作:

```sh
node scripts/tauri.mjs build --features smoke-test --bundles app
EUCALY_NATIVE_UI_TEST=1 EUCALY_PROJECT_DRAG_TEST=1 node scripts/tauri-app-test.mjs
node scripts/tauri.mjs build --bundles app
```

Tauriの専用試験はmacOS実WebView内の合成DragEventからRust IPC・保存までを確認する。Electron上の実マウス操作で検証していた `test:project-drag` は、Electron版の廃止に伴い削除した（下の検証記録に残る実施結果は削除前のもの）。WindowsのHTML5ドラッグを有効にするため、[Tauri公式仕様](https://v2.tauri.app/reference/config/#dragdropenabled)に従ってネイティブのファイルドロップハンドラーを無効にしている。Windows実機のマウス操作は別途確認が必要。

画面描画を含めない常駐ライフサイクル試験:

```sh
node scripts/tauri.mjs build --features smoke-test --bundles app
EUCALY_NATIVE_UI_TEST=1 EUCALY_TRAY_TEST_ONLY=1 node scripts/tauri-app-test.mjs
node scripts/tauri.mjs build --bundles app
```

トレイ登録・タイトル・×による非表示・Command/TerminalのPID維持・非表示中のPTY入出力・再表示・明示終了によるプロセスとAPIの後処理を確認する。メニューの実クリック、最小化アニメーション、画面描画はロック解除済みのデスクトップで別に確認する。

macOSからWindows x64へクロスビルドする場合:

```sh
rustup target add x86_64-pc-windows-msvc
cargo install cargo-xwin --locked
brew install llvm lld
export PATH="$HOME/.cargo/bin:/opt/homebrew/opt/llvm/bin:/opt/homebrew/opt/lld/bin:$PATH"
EUCALY_TAURI_TARGET=x86_64-pc-windows-msvc npm run tauri:prepare
XWIN_ARCH=x86_64 node scripts/tauri.mjs build --runner cargo-xwin --target x86_64-pc-windows-msvc --no-bundle
EUCALY_TAURI_TARGET=x86_64-pc-windows-msvc npm run tauri:package
```

`tauri:prepare` は共通の `src-tauri/engine` を対象OS用に生成し直すので、各OSのビルドとパッケージ作成を順番に終えてから対象を切り替える。macOS開発へ戻る場合は `npm run tauri:prepare` を実行する。クロスビルドではポータブル版のフォルダーを生成する。Windowsでの実行確認にはWebView2が入ったWindows実機が必要。

WindowsのVCランタイム設定にはTauri標準の処理を使う。`+crt-static` を追加すると、このcargo-xwin構成ではUniversal CRTのリンク指定が競合する。

## 構成と根拠

- `src-tauri/src/main.rs`: Rustホスト、IPC、順序付きChannel、ネイティブ連携、終了処理。
- `src/tauri/engine.ts`: 非公開stdioと共有エンジンへの接続、保存先の同時使用防止。
- `src/renderer/tauri-bridge.ts`: ReactからTauriコマンドへのアダプター。
- `scripts/tauri-prepare.mjs`: Node/PTY同梱と画面生成。
- 実行コマンドの承認・パス検証は共有エンジン内で行い、MCPのHTTP経路にクリップボード・ウィンドウAPIは公開しない。
- Rustから画面への出力はTauri Channelを使用する。リモートページのナビゲーションを拒否し、ローカルWorkspaceウィンドウに限定する。

実装時に参照した公式資料: [外部バイナリの同梱](https://v2.tauri.app/develop/sidecar/)、[Rustから画面へのChannel](https://v2.tauri.app/develop/calling-frontend/)、[Dialog](https://v2.tauri.app/plugin/dialog/)、[Clipboard](https://v2.tauri.app/plugin/clipboard/)、[Opener](https://v2.tauri.app/plugin/opener/)、[Notification](https://v2.tauri.app/plugin/notification/)、[System Tray](https://v2.tauri.app/learn/system-tray/)。

## 検証記録

旧版の検証日: 2026-11-02。1.3.0の追加検証は以下に記録。

- macOS Apple Silicon: Tauriネイティブアプリのビルド、同梱Node/PTY、MCP、タグ更新でPID・承認が維持されること、設定永続化、終了時の管理プロセス停止を確認。
- macOS実画面: OSのフォルダ選択、ターミナル表示、Cmd+Qからの終了と子プロセス停止を確認。QuitはRust側の終了処理を経由する独自メニューに接続。
- 実WebViewの29項目: 画面起動・PTY・タグ・設定・複数ウィンドウ・API境界、バージョン表示、最下行と右端の表示を確認。文字サイズ13/19/24pxと高さ301/367/480pxの組み合わせ、検索バー、120行出力後の最下端プロンプトを確認。画像に近い930×538pxのターミナル領域・13pxの文字でも確認し、最下行のヒットテストでステータスバーに覆われていないことを検証。
- 見切れの再現: 修正前は最下行が描画領域より約17px下へはみ出した。修正後はすべての試験サイズで表示領域内に収まることを計測。`artifacts/tauri-clipping-before.json` と `artifacts/tauri-clipping-after.json` に記録。
- エンジン単体の追加試験: 17 MCPツールの公開、承認前の実行拒否、snapshot/resize、同じ保存先での二重起動拒否、ホスト切断時のPTY終了を確認。
- Windows x64: クロスビルド成功。9個のネイティブバイナリのPEアーキテクチャ、PTYのNode-API export、VCランタイムDLLの追加依存がないこと、MCP/CLI/PTYの配布構成を検証。結果は配布フォルダ内の `package-verification.json`。実機での起動試験は未実施。
- macOSの配布フォルダからの起動・MCP接続、`eucaly-mcp --version` / `--config json`、ZIP CRCを確認。試験用IPCを含まない通常ビルドを配布。

Windowsでの受け入れ確認: WebView2を用意し、ZIPを展開して `Eucaly.exe` を起動 → `eucaly.cmd doctor --json` の `connected: true` を確認 → 一時プロジェクトにコマンドを登録・承認して実行 → タグ追加・検索 → New terminalで入力 → ×と最小化それぞれで収納し、タスクバーボタンが消え、PIDとMCP接続が維持されることを確認 → 通知領域の左クリックと右クリックの「Eucaly を表示」で再表示 → 複数Workspaceでも収納・復帰 → 「Eucaly を終了」で管理プロセスが停止することを確認する。

## 1.3.0の検証記録（2026-11-08）

- `npm run check`: 型検査・ビルド・共通バックエンド31件が成功。
- macOSの実Tauriアプリ: 常駐ライフサイクル8項目が成功。2つのウィンドウのタイトル、通知領域の登録、全ウィンドウを閉じた後のCommand/TerminalのPID維持、隠れた状態のPTY入力と出力、既存ウィンドウの再表示、メニューと共通の終了処理でCommand/Terminal・エンジン・APIが終了することを確認。記録: `artifacts/tauri-1.3.0-tray-report.json`。
- ロック解除後、ターミナル描画・タグ編集・設定表示・常駐からの再表示を含む35項目まで確認。配布版の実画面では `Eucaly 1.3.0`、最小化アニメーション、「Quit Eucaly」の実クリックと終了後のプロセス/APIの後処理を確認。`artifacts/tauri-1.3.0-interactive-report.json` に記録。最小化状態をネイティブAPIで待つ自動試験はタイムアウトし、未解決として `artifacts/tauri-1.3.0-minimize-diagnostic-report.json` に保存。完全な画面試験の成功とは扱わない。トレイメニュー自体の実クリックも操作APIから取得できず未検証。
- 通常ビルドのmacOS配布フォルダから起動し、同梱Node/MCP・PTY・保存・終了時の後処理を確認。
- Windows x64はクロスビルド成功。9個のPE/CPU種別・Node-API・DLL依存・配布構成、両OSのZIP CRC/SHA-256を検証した。両配布バイナリに試験用IPCが含まれないことを確認。Windowsの起動・通知領域の実操作は、Windows実機での確認が必要。

## 1.3.1の検証記録（2026-11-08）

- `npm run check`: 型検査・ビルド・共通バックエンド31件が成功。
- 通常ビルドのmacOS実アプリで、1.3.1の同梱Node/MCP・PTY・設定保存・終了時の管理プロセス/APIの後処理を確認。
- Windows配布構成の静的検証結果は、配布フォルダ内の `package-verification.json` に同梱する。Windows実機での起動、最小化による収納、トレイクリックによる復帰は未検証。
- macOSの最小化自動試験の未解決事項は、上記1.3.0の記録を参照。今回の収納処理の追加はWindowsだけに適用する。

## 1.4.0の検証記録（2026-12-11）

- `npm run check`: 型検査・ビルド・共通バックエンド33件が成功。プロジェクト移動の永続化、他Workspaceと実行中PTY・承認・YAMLの維持、不正/古い移動先の拒否、保存失敗時の状態復元を確認。
- `npm run test:project-drag`: 共有React画面で実マウスによる上下・末尾へのドラッグ、折りたたみ、検索中の並べ替え、キーボード移動、Escキャンセル、既存コマンドのドラッグ、別ウィンドウ同期、再読み込み、保存、PID・承認の維持を確認。画像: `artifacts/project-drag-indicator.png` / `artifacts/project-drag-result.png`。
- macOS実Tauriアプリの専用8項目が成功。WebKit内の合成DragEventとキーボードイベントから、Rust IPC・保存を通る並べ替え、PID・承認・定義の維持、ドラッグ表示の解除を確認。終了後のプロセス/APIの後処理も成功。記録: `artifacts/tauri-1.4.0-project-drag-report.json`。
- Windows実機でのドラッグ操作・起動試験は未実施。配布フォルダの `package-verification.json` はPE/Node-API/依存DLL・配布構成の静的検証結果であり、実機操作とは区別する。
