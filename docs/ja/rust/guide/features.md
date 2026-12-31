# Cargo feature

`buicl` crate にランタイム依存はありません。Cargo feature で任意モジュールを選択します。

| Feature | Module | デフォルト |
| --- | --- | --- |
| `completion` | シェル補完スクリプト | 有効 |
| `config` | JSON 設定、merge、XDG パス、保存 | 有効 |
| `manpage` | Roff manpage の描画 | 有効 |
| `prompt` | 対話型・行ベースのプロンプト | 有効 |
| `render` | テーブル、カラム、logger、spinner | 有効 |

## Full と core-only

デフォルトでは一覧の全モジュールが有効です。

```toml
[dependencies]
buicl = "0.1"
```

コアのみを使うにはデフォルトを無効にします。

```toml
[dependencies]
buicl = { version = "0.1", default-features = false }
```

必要な機能だけ有効にすることもできます。

```toml
[dependencies]
buicl = { version = "0.1", default-features = false, features = ["prompt", "render"] }
```

feature モジュールと crate root の再 export は、有効化した場合のみコンパイルされます。
コアの宣言、パーサー、ヘルプ、IO、plugin、検証は feature なしでも利用できます。

## バイナリサイズ

[`minsize`](https://github.com/nazozokc/buicl/blob/main/rust/crates/buicl/examples/minsize.rs)
プローブは各 feature セットでビルドした完成形の CLI バイナリです（Linux x86-64、
rustc 1.99.1、release プロファイル `lto = "thin"` + `strip = true`）。

| ビルド | バイナリサイズ |
| --- | --- |
| デフォルト feature（フル機能） | 850 KB |
| `--no-default-features`（コアのみ） | 747 KB |

再現:

```sh
cargo build --release --example minsize
cargo build --release --no-default-features --example minsize
```

Node.js もインタープリタもランタイムのインストールも不要です。対象マシンに
コピーしてそのまま実行できます。

Rust API は同期型です。パターン検証は正規表現ではなく predicate と label を使い、
環境変数は IO 作成時に snapshot されます。詳細は
[crate API リファレンス](https://docs.rs/buicl) を参照してください。
