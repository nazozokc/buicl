# buicl

Zero-dependency, type-safe CLI toolkit. Declare your command tree once, and parsing, validation, help, and exit codes all derive from that declaration.

```ts
import { arg, command, defineCli, main } from "@buicl/full";

const cli = defineCli({
  name: "greet",
  version: "0.1.0",
  description: "greet someone",
  commands: {
    hello: command({
      description: "greet one person",
      args: {
        name: arg.positional({ description: "who to greet" }),
        loud: arg.boolean({ short: "l", description: "shout" }),
      },
      run: ({ values, io }) => {
        const greeting = `hello ${values.name}`;
        io.stdout(`${values.loud === true ? greeting.toUpperCase() : greeting}\n`);
      },
    }),
  },
});

await main(cli);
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

## Features

- **Zero runtime dependencies** — Node standard library only. It doesn't even use `node:util`'s `parseArgs` (which can't handle subcommands, bundled short options, or `--no-x`).
- **The declaration is the single source of truth** — Type inference, parsing, validation, and help all come from the same declaration.
- **`run()` only returns an exit code** — It never calls `process.exit`, so tests need no mocks.
- **Help is a pure function** — `cli.help()` returns a string, reusable for tests, documentation generation, and manpages.
- **Typed global options** — declare `globals` once and build commands with `commands: (cmd) => ...`; `run`'s `values` sees them.
- **Fails at definition time** — Duplicate short flags, reserved names, `required`/`default` conflicts, and variadic positional placement throw at import time.
- **Measures CJK and emoji width** — East Asian Width and combining characters are implemented in-house, so `padEnd` never misaligns columns.

## Install

```sh
pnpm add @buicl/full
```

Prefer the smallest build? `@buicl/mini` is the core only: declaration, parsing, routing, help and exit codes, without prompts, configuration, completion or manpages.

Requires Node.js 22 or later. ESM only.

## Rust

A feature-complete port lives in [`rust/`](./rust/): the same declaration drives
parsing, validation, help, and exit codes, with zero runtime dependencies and
no Node.js at runtime — one binary of 850 KB (747 KB core-only).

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

Help output, error messages, and exit codes match the TypeScript
implementation (`just rs-parity`), and `just rs-bench` measures parse/help
throughput on both sides. See the
[Rust guide](https://nazozokc.github.io/buicl/rust/guide/getting-started) and
[which to choose](https://nazozokc.github.io/buicl/comparison).

## Documentation

Full guides and API reference: **https://nazozokc.github.io/buicl/**

- [Getting started](https://nazozokc.github.io/buicl/guide/getting-started)
- [Guide](https://nazozokc.github.io/buicl/guide/commands)
- [API reference](https://nazozokc.github.io/buicl/api/reference)

## For AI agents

The published packages ship their documentation as Markdown, so an agent can read it offline from `node_modules`:

- `llms.txt` - index of every bundled page
- `llms-full.txt` - every page in one file
- `docs/*.md` - one page per file
- `AGENTS.md` - entry points and rules for generated code

The TypeScript declarations in `dist/*.d.ts` are the authoritative API.

## Stability

Pre-1.0: the public API is the exports of `@buicl/full` (including its documented subpaths) and `@buicl/mini`. Patch releases never break it, minor releases may, and every removal is recorded in [CHANGELOG.md](./CHANGELOG.md). Export names are pinned by a snapshot test. See the [design notes](https://nazozokc.github.io/buicl/guide/design) for the full policy.


## Development

```sh
pnpm typecheck   # tsc --noEmit
pnpm test        # vitest
pnpm lint        # eslint
pnpm build       # tsdown (ESM + d.ts)
pnpm docs:dev    # VitePress docs
```

## License

MIT
