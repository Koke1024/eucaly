# Eucaly

Eucaly は、開発サーバーやワーカー、対話ターミナル、ログをプロジェクトごとに管理する Windows・macOS 向けデスクトップアプリです。日本語と英語に対応しています。[参考にした機能仕様書](docs/specification.md) に基づく非公式の独立実装です。

![Eucaly の日本語画面。左にプロジェクト一覧、中央に Web フロントの更新ログ、右に API サーバーのリクエストを表示](docs/screenshots/workspace.png)

*架空の EC サイト「Mori Market」の開発例です。プロジェクト名、ログ、リソース使用量はすべてサンプルです。*

<details>
<summary>統合ログとダッシュボードの画面を見る</summary>

**統合ログ** — 「POST」と「注文」を強調して、API が注文を受け付けてからワーカーが確認メールを送るまでを追えます。

![Web フロント、API サーバー、ワーカーのログを時系列に表示し、注文処理の行と警告を色分けした画面](docs/screenshots/logs.png)

**ダッシュボード** — CPU とメモリの推移をグラフで確認し、プロジェクトごとの稼働状況を一覧できます。

![ライトテーマのダッシュボード。CPU 使用率とメモリ使用量のグラフ、5つのプロジェクトの稼働件数を表示](docs/screenshots/dashboard.png)

</details>

## 主な機能

| 機能 | できること |
| --- | --- |
| プロジェクト管理 | ワークスペースごとにプロジェクトを整理し、タグ、稼働状態、お気に入りで絞り込めます。 |
| コマンド実行 | 起動・停止・再起動を個別またはグループ単位で操作できます。依存関係、ヘルスチェック、自動起動、ファイル変更時の再起動を設定できます。 |
| ターミナル | タブや上下・左右の分割表示で複数の端末を操作できます。選択中の項目、タブの順序、分割位置はワークスペースごとに復元されます。 |
| 診断と監視 | 起動に失敗した原因の候補やポートの使用状況を確認できます。ダッシュボードには CPU とメモリの推移が表示されます。 |
| ログと履歴 | 複数のコマンドの出力をまとめて検索し、絞り込んだ行をテキストや JSON で書き出せます。実行履歴では稼働時間や終了コードを確認できます。 |
| 環境と設定 | 開発・テスト・本番の環境を切り替え、機密値は OS の資格情報ストアに保存できます。テンプレートの再利用や設定のバックアップにも対応しています。 |
| 外部連携 | CLI や [MCP](docs/mcp.md) から、起動中のアプリの状態を確認したり、コマンドや設定を操作したりできます。 |

## 起動

[GitHub Releases](https://github.com/Koke1024/eucaly/releases/latest) から、お使いの環境に合うファイルをダウンロードします。

- **Windows x64** — `-setup.exe` を実行してインストールし、スタートメニューから Eucaly を開きます。
- **macOS（Apple Silicon）** — `.dmg` を開き、`Eucaly` フォルダーごと「アプリケーション」にコピーして、中の `Eucaly.app` を開きます。

アプリの実行に必要な Node.js は同梱されています。登録するコマンドに必要なツールは別途用意します。

ソースから起動するには、Node.js 22.12 以降、npm、Rust stable、各 OS の [ビルド環境](docs/tauri.md#ソースからビルド) が必要です。

```sh
npm ci
npm run tauri:dev
```

**表示言語**は **設定 → 一般 → 表示言語 / Language** で選び、**設定を保存** で切り替えます。英語の画面では **Settings → General → Language / 表示言語 → 日本語 → Save settings** の順です。

## 最初のプロジェクト

1. **プロジェクトを追加** でフォルダーを選びます。ルートに `eucaly.yml` があれば、定義されたコマンドが一覧に並びます。
2. コマンドを選び、**内容を確認** で実行内容と作業フォルダーを確認します。実行を許可する場合は **このコマンドを承認** を選びます。
3. **起動** でコマンドを実行します。承認しただけでは起動しません。
4. **新規ターミナル** で対話シェルを開けます。自分用のコマンドは **新規コマンド** からローカルに保存できます。

試すには [examples/demo](examples/demo) を追加します。シェルから `node` を実行できる環境で **Web server** を起動すると、`http://127.0.0.1:4178` で応答します。サンプルの自動起動はすべてオフです。

## サイドバーと一括操作

プロジェクト名の横の数字はコマンドとターミナルの合計です。例えば、3件のうち1件が実行中なら **1/3**、すべて停止中なら **3** と表示します。絞り込み中は一致する項目だけを数えます。通常のコマンドだけのプロジェクトでは、プロジェクト名の直下にコマンドが並びます。

- **並べ替え**　プロジェクト名をドラッグして挿入線の位置にドロップするか、名前にフォーカスして `Alt+↑` / `Alt+↓` で移動します。固定したプロジェクトと通常のプロジェクトは、それぞれの範囲内で並べ替えます。順序は再起動後も保持されます。
- **絞り込み**　名前、コマンド、タグ、稼働状態、お気に入りを組み合わせて検索できます。絞り込みで項目が隠れても、開いている端末と実行中のプロセスは維持されます。
- **一括操作**　プロジェクト名の右の **…** で対象件数を確認します。絞り込み中の初期対象は **絞り込み結果** です。**プロジェクト全体** を選ぶと非表示のコマンドも含みます。対話ターミナルは対象外です。

**すべて再起動** は停止中の承認済みコマンドも起動します。**実行グループ** の操作は絞り込みにかかわらずグループ全体が対象です。

## 常駐と終了

ウィンドウの **×** は画面を隠します。コマンド、ターミナル、MCP 接続は維持されます。Windows では最小化でも通知領域に収納され、アイコンを左クリックすると全ウィンドウが戻ります。macOS ではメニューバーから **Eucaly を表示** を選びます。

**Eucaly を終了** を選ぶと、アプリが管理するコマンドとターミナルも停止します。Windows では通知領域のアイコンを右クリックして終了します。macOS では `Cmd+Q` でも終了できます。

## CLI

配布フォルダーの CLI は Windows では `.\eucaly.cmd`、macOS では `./eucaly` です。次の例はソースから使う場合の手順です。`npm run build` で CLI と MCP サーバーをビルドし、アプリを起動してから実行します。

```sh
node bin/eucaly.cjs --version
node bin/eucaly.cjs doctor --json
node bin/eucaly.cjs version
node bin/eucaly.cjs projects
node bin/eucaly.cjs projects add /absolute/project/path
node bin/eucaly.cjs processes list
node bin/eucaly.cjs processes review PROCESS_ID
node bin/eucaly.cjs processes trust PROCESS_ID REVIEW_HASH
node bin/eucaly.cjs processes start PROCESS_ID
node bin/eucaly.cjs commands restart-running PROJECT_ID
node bin/eucaly.cjs activity
node bin/eucaly.cjs notify "Build completed" "The local build has finished."
```

`PROCESS_ID` と `PROJECT_ID` には ID の一意な先頭部分や、重複しない完全な名前も使えます。`REVIEW_HASH` には確認した実行内容のハッシュを指定します。`--version` は CLI 自身、`version` は接続先のアプリのバージョンです。全操作は `node bin/eucaly.cjs --help` で確認できます。

## MCP 連携

AI クライアントから使えるツールは通常39種類、読み取り専用では16種類です。ソースからビルドした場合は、クライアントに合わせて次のどちらかで接続設定を表示します。

```sh
node bin/eucaly-mcp.cjs --config json
node bin/eucaly-mcp.cjs --config codex
```

出力をクライアントに登録して再接続します。読み取り専用にする場合は `--read-only` を付けて設定を生成します。要求された設定やコマンドの出力は接続先の AI クライアントに渡ります。**ログに出力された機密値はマスクされません。**

[接続手順とツール一覧](docs/mcp.md) · [JSON の設定例](examples/mcp/eucaly.mcp.json) · [Codex 用 TOML](examples/mcp/codex.toml)

## ドキュメント

- [操作ガイド](docs/tauri.md) — タグ、ショートカット、起動設定、ログ、バックアップ、保存先
- [ビルドと配布](docs/tauri.md#ソースからビルド) — 必要な環境、開発起動、配布フォルダーの作成
- [実装と検証](docs/implementation.md) — 内部構成、実行ルール、テスト方法
