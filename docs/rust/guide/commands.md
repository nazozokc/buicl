# Commands and arguments

Build a command tree with `command(...)`, then pass it to `define_cli(...)`.
Declarations are validated when the CLI is created; invalid names and
conflicting argument settings return `DefineError`.

## Arguments and values

Use the `arg` constructors for strings, numbers, booleans, counters, enums,
custom values, and positionals. Configure an argument with builder methods:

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

Handlers receive a run context with parsed `Values`. Read values using the
getter matching the declared kind (`get_str`, `get_bool`, `get_f64`,
`get_count`, `get_string_list`, or `get_custom`).

## Nested commands

Commands can contain child commands. The command tree drives parsing and help;
the same declarations are used for both.

## Errors and help

`define_cli` returns `Result<Cli, DefineError>`. Runtime parsing and validation
errors are represented by the crate's error types and reported by `run` /
`main`. Help text is rendered from the declaration.

For exact signatures and builder methods, consult the
[crate API reference](https://docs.rs/buicl).
