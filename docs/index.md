---
layout: home

hero:
  name: buicl
  text: Build a CLI from a single declaration
  tagline: A zero-dependency, type-safe CLI toolkit. Declare your command tree once, and parsing, validation, help, and exit codes all derive from that declaration.
  image:
    src: /logo.svg
    alt: buicl
  actions:
    - theme: brand
      text: Get started
      link: /guide/getting-started
    - theme: alt
      text: GitHub
      link: https://github.com/nazozokc/buicl

features:
  - title: Zero runtime dependencies
    details: Node standard library only. It doesn't even use node:util's parseArgs (which can't handle subcommands, bundled short options, or --no-x).
  - title: The declaration is the single source of truth
    details: Type inference, parsing, validation, and help all come from the same declaration. Definitions and implementation never drift apart.
  - title: run() just returns an exit code
    details: It never calls process.exit, so tests need no mocks. Only main() touches process.
  - title: Help is a pure function
    details: cli.help() returns a string. Reuse it for tests, documentation generation, and manpage generation.
  - title: Measures Japanese and emoji width
    details: East Asian Width and combining characters are implemented in-house. No column misalignment from padEnd.
  - title: Fails at definition time
    details: Duplicate short flags, reserved names, required/default conflicts, and variadic positional placement all throw at import time.
---

## Choose an implementation

- [TypeScript](/typescript/) — Node.js API with compile-time type inference and
  asynchronous prompts.
- [Rust](/rust/) — synchronous API with Cargo feature flags and runtime
  `Values` getters.
