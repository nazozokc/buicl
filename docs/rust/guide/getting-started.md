# Getting started

## Add buicl

Add the crate to your project:

```toml
[dependencies]
buicl = "0.1"
```

The default feature set includes the full Rust surface. To use the core-only
variant:

```toml
[dependencies]
buicl = { version = "0.1", default-features = false }
```

## Define a CLI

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

The parser validates the declaration before running. Runtime values are exposed
through `Values` getters. `Cli::main` is the process-facing convenience entry
point; use `Cli::run` with an `Io` when you need explicit IO or tests.

## Run it

```sh
cargo run -- hello Ada
cargo run -- --help
```

## Next steps

- [Commands and arguments](/rust/guide/commands)
- [Feature flags](/rust/guide/features)
- [Rust API reference](https://docs.rs/buicl)
