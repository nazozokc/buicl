# どちらを選ぶ？

2 つの実装は同じ設計です。1 つの宣言がパース、検証、ヘルプ、終了コードを
導きます。挙動は意図的に一致しており、`rust/scripts/parity.sh` がヘルプ出力・
エラーメッセージ・終了コードを1ケースずつ diff します。違るのは、それぞれの
言語が得意な領域です。

| | TypeScript | Rust |
| --- | --- | --- |
| ランタイム | Node.js 22 以降 | 不要: 配布するバイナリ1本（850 KB、コアのみ 747 KB） |
| 型安全 | コンパイル時: `ctx.values` が宣言に絞り込まれ、`oneOf` の選択肢はリテラルのまま、`IsPresent` が不在キーを除外 | parse 時: 型付き getter（`get_str`, `get_f64` …）が `Option` を返し、エラーは `Result` ベース |
| 並行性 | `async` の run・フック・プロンプト | 設計上同期型 — 必要なら自分の `main` にランタイムを包く |
| 検証パターン | `.pattern()` で `RegExp` | predicate と label（ゼロ依存ビルドに正規表現エンジンなし） |
| プラグイン | 型付き設定のプレーンオブジェクト（`definePlugin`） | trait ベース、コンパイル時に組み込み |
| 配布 | `pnpm add @buicl/full`（JS+型定義 約190 KB、Node 必須） | `cargo add buicl`、バイナリを対象マシンにコピーするだけ |
| 計測スループット | run 9.9 µs/op、help 22 µs/op | run 4.6 µs/op、help 10 µs/op — 約2.2倍高速（`just rs-bench`） |

## TypeScript を選ぶとき

- **コンパイル時型が最重要。** values オブジェクトが実行前に、宣言の内容へ
  絞り込まれます。
- **コマンド本体で `await` が欲しい。** `fetch` や DB 呼び出しをそのまま
  `run`・フック・プロンプトに書けます。
- **`RegExp` パターンを使いたい。** `.pattern(/…/)` で慣れ親しんだ正規表現で
  検証できます。
- **利用者が Node 環境。** CLI 自体にコンパイルがなく、ソースから直接
  反復できます。

## Rust を選ぶとき

- **対象マシンにランタイムがない。** バイナリ1本を配ればよく、Node.js の
  インストールもバージョン固定も不要です。
- **実行前に失敗させたい。** 不正な宣言は `define_cli` が
  `Result<Cli, DefineError>` を返し、parse エラーはすべて `?` で扱える型付き
  エラーです。
- **スループットとサイズが重要。** 我々の計測で parse/help とも約2.2倍高速、
  feature flag でコアのみなら 747 KB に間引きできます。
- **同期コードを好みたい。** イベントループも `await` もなし — 普通の関数が
  `Result` を返すだけです。

数値は Linux x86-64（rustc 1.99.1、Node 26）で `just rs-bench` と `minsize`
サンプルにより計測したものです。お使いの環境でも実行できます。サイズ表は
[Rust feature ガイド](/ja/rust/guide/features)、型レベル API は
[TypeScript ドキュメント](/ja/typescript/) を参照してください。
