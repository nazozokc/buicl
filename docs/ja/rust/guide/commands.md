# コマンドと引数

`command(...)` でコマンドツリーを作り、`define_cli(...)` に渡します。
宣言は CLI の作成時に検証され、名前の重複や引数設定の衝突は `DefineError` になります。

## 引数と値

`arg` のコンストラクターで文字列、数値、真偽値、カウンター、列挙、独自型、
位置引数を定義できます。builder メソッドで設定します。

```rust
use buicl::{arg, command, define_cli};

let cli = define_cli(
    "deploy",
    "Deploy an application",
    vec![
        command("run")
            .description("Start a deployment")
            .args(vec![
                arg::string("environment").required(true).short('e'),
                arg::boolean("dry-run").default(false),
            ])
            .run(|ctx| {
                let environment = ctx.values.get_str("environment").unwrap_or("dev");
                let dry_run = ctx.values.get_bool("dry-run").unwrap_or(false);
                println!("Deploying to {environment}; dry-run={dry_run}");
                Ok(0)
            }),
    ],
)?;
# Ok::<(), buicl::DefineError>(())
```

ハンドラーにはパース済み `Values` を含む実行コンテキストが渡されます。
宣言した型に応じて `get_str`、`get_bool`、`get_f64`、`get_count`、
`get_string_list`、`get_custom` を使います。

## ネストしたコマンド

コマンドには子コマンドを持たせられます。同じ宣言がパースとヘルプの両方に使われます。

## エラーとヘルプ

`define_cli` は `Result<Cli, DefineError>` を返します。実行時のパース・検証エラーは
crate のエラー型で表され、`run` / `main` が報告します。ヘルプは宣言から描画されます。

builder の詳細は [crate API リファレンス](https://docs.rs/buicl) を参照してください。
