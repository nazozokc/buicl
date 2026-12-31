# はじめに

## buicl を追加する

Cargo.toml に crate を追加します。

```toml
[dependencies]
buicl = "0.1"
```

デフォルト feature では Rust 版の全機能が有効です。コアのみを使う場合:

```toml
[dependencies]
buicl = { version = "0.1", default-features = false }
```

## CLI を定義する

```rust
use buicl::{arg, command, define_cli, Values};

fn main() {
    let cli = define_cli(
        "greet",
        "Print a greeting",
        vec![
            command("hello")
                .description("Greet someone")
                .args(vec![arg::string("name").required(true)])
                .run(|ctx| {
                    let name = ctx.values.get_str("name").unwrap_or("world");
                    println!("Hello, {name}!");
                    Ok(0)
                }),
        ],
    )
    .expect("valid CLI definition");

    std::process::exit(cli.main());
}
```

宣言は実行前に検証されます。実行時の値は `Values` の getter で取得します。
`Cli::main` はプロセスと接続する簡易 API です。IO を指定したい場合やテストでは
`Cli::run` を使います。

## 実行する

```sh
cargo run -- hello Ada
cargo run -- --help
```

## 次に読むページ

- [コマンドと引数](/ja/rust/guide/commands)
- [Cargo feature](/ja/rust/guide/features)
- [Rust API リファレンス](https://docs.rs/buicl)
