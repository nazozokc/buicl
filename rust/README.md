# buicl (Rust)

Rust port of the buicl TypeScript CLI toolkit in `../packages`. The same
declaration drives parsing, validation, help and exit codes.

## Status

- **Phase 1 (core) — done.** Declaration builder, definition-time
  validation, the full parse pipeline (tokenize → walk → coerce → bind),
  help rendering, messages (English/Japanese), plugins and hooks, the
  `__complete` protocol, width/style helpers and test capture IO.
  `cargo test --no-default-features` is the `@buicl/mini` equivalent.
- **Phase 2 (full) — done.** Completion scripts, manpage, render,
  config (hand-written JSON, zero dependencies), and prompts ship behind
  default features. `PromptSession` owns stream buffering; borrowed
  streams support deterministic non-interactive testing, while the process
  session supports Unix raw-mode key prompts.

## Differences from the TypeScript API

- **Synchronous.** `run` and the hooks are plain functions returning
  `Result<i32, …>`; there is no async runtime. Wrap a runtime in your own
  `main` if you need one.
- **Values are read through getters** (`get_str`, `get_f64`, `get_count`,
  `get_string_list`, `get_custom::<T>()`). TypeScript narrows the values
  object at compile time; Rust verifies at parse time instead.
- **`pattern` is a predicate**, not a regular expression:
  `.pattern(label, |s| …)`. There is no regex engine in a zero-dependency
  build.
- The environment is snapshotted when the IO is built, where TS reads
  `process.env` live.
- `define_cli` returns `Result<Cli, DefineError>` instead of throwing.

## Development

```sh
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
cargo test --workspace --no-default-features
bash scripts/parity.sh   # diffs this demo CLI against the TS one
bash scripts/bench.sh    # parse/help throughput vs the TypeScript side
```

`examples/` holds the parity demo, the `bench` benchmark, and the `minsize`
size probe behind the [binary size table](../docs/rust/guide/features.md).

Zero runtime dependencies are a design rule, inherited from the TypeScript
implementation. `Cargo.lock` is committed.
