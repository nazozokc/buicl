# Which to choose?

Both implementations share one design: a single declaration drives parsing,
validation, help, and exit codes. The behavior matches by design — help
output, error messages, and exit codes are diffed case by case by
`rust/scripts/parity.sh`. What differs is where each language plays to its
strengths.

| | TypeScript | Rust |
| --- | --- | --- |
| Runtime | Node.js 22 or later | None: one binary you ship (850 KB, 747 KB core-only) |
| Type safety | Compile time: `ctx.values` narrows to the declaration, literal `oneOf` choices, `IsPresent` | Parse time: typed getters (`get_str`, `get_f64`, …) return `Option`; errors are `Result`-based |
| Concurrency | `async` run, hooks, and prompts | Synchronous by design — wrap a runtime in your own `main` |
| Validation patterns | `RegExp` via `.pattern()` | Predicates with labels (no regex engine in a zero-dependency build) |
| Plugins | Plain objects with typed settings (`definePlugin`) | Trait-based, compiled in |
| Distribution | `pnpm add @buicl/full` (≈190 KB of JS and types, needs Node) | `cargo add buicl`, copy the binary to the target machine |
| Measured throughput | run 9.9 µs/op, help 22 µs/op | run 4.6 µs/op, help 10 µs/op — about 2.2× faster (`just rs-bench`) |

## Choose TypeScript when

- **Compile-time typing matters most.** The values object narrows to what the
  declaration says, at the call site, before anything runs.
- **Command bodies need `await`.** A `fetch` or database call fits directly
  into `run`, hooks, and prompts.
- **You want `RegExp` patterns.** `.pattern(/…/)` validates with the regular
  expressions you already know.
- **Your users are on Node.** No compile step for the CLI itself; iterate
  directly on the source.

## Choose Rust when

- **The target machine has no runtime.** Ship one binary; there is no
  Node.js to install or version-pin.
- **You want failures before execution.** `define_cli` returns
  `Result<Cli, DefineError>` for invalid declarations, and every parse error
  is a typed error you handle with `?`.
- **Throughput and footprint matter.** About 2.2× faster parse/help in our
  measurement, and feature flags trim the binary to 747 KB for the core.
- **You prefer synchronous code.** No event loop, no `await` churn — plain
  functions returning `Result`.

Numbers were measured on Linux x86-64 (rustc 1.99.1, Node 26) with
`just rs-bench` and the `minsize` example; run them on your own hardware.
See the [Rust feature guide](/rust/guide/features) for the size table and the
[TypeScript docs](/typescript/) for the type-level API.
