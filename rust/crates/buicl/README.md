# buicl

Zero-dependency, type-safe CLI toolkit for Rust. Declare your command tree
once; parsing, validation, help, and exit codes all derive from that
declaration.

- **Zero runtime dependencies** — the standard library only, every feature
  included.
- **Definition-time validation** — an invalid declaration fails as
  `Result<Cli, DefineError>` before anything runs.
- **One declaration drives everything** — help, the `__complete` protocol,
  manpages, and English/Japanese error messages.
- **Feature flags** — the default set is the full surface;
  `--no-default-features` builds the core parser only.

## Install

```toml
[dependencies]
buicl = "0.13.0"
```

## Example

```rust
use buicl::{arg, define_cli, CliConfig, Command};

fn main() {
    let cli = define_cli(
        CliConfig::new("greet")
            .version("0.1.0")
            .description("greet someone")
            .command(
                "hello",
                Command::new()
                    .description("greet one person")
                    .arg("name", arg::positional().description("who to greet"))
                    .arg("loud", arg::boolean().short('l').description("shout"))
                    .run(|ctx| {
                        let name = ctx.values.get_str("name").unwrap_or_default();
                        let greeting = format!("hello {name}");
                        let loud = ctx.values.get_bool("loud").unwrap_or(false);
                        ctx.io.stdout(&format!(
                            "{}\n",
                            if loud { greeting.to_uppercase() } else { greeting }
                        ));
                        Ok(0)
                    }),
            ),
    )
    .expect("greet defines");
    std::process::exit(cli.run_process());
}
```

```console
$ greet hello world
hello world
$ greet hello world -l
HELLO WORLD
$ greet hello
✗ missing required argument '<name>'
Run `greet help` for usage.
```

## Feature flags

| Feature | Module | Default |
| --- | --- | --- |
| `completion` | Shell completion scripts | Yes |
| `config` | JSON config, merging, XDG paths, and saving | Yes |
| `manpage` | Roff manpage rendering | Yes |
| `prompt` | Interactive and line-based prompts | Yes |
| `render` | Tables, columns, logger, and spinner | Yes |

## Which implementation?

The same toolkit ships for Node.js as
[`@buicl/full`](https://www.npmjs.com/package/@buicl/full). Help output,
error messages, and exit codes match by design; see
[which to choose](https://nazozokc.github.io/buicl/comparison) for the
trade-offs (compile-time types and `async` on the TypeScript side, one
binary and no runtime on this side).

## Links

- [Documentation](https://nazozokc.github.io/buicl/rust/guide/getting-started)
- [API reference](https://docs.rs/buicl)
- [Repository](https://github.com/nazozokc/buicl)

## License

MIT
