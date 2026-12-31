# TypeScript

The TypeScript implementation is the original buicl API for Node.js. It offers
type-inferred command declarations, asynchronous prompts, and feature packages.

## Start here

- [Getting started](/guide/getting-started)
- [Guides](/guide/commands)
- [Public API reference](/api/reference)
- [Examples](/examples/otenki)

## Why TypeScript

- **Types are inferred from the declaration.** `ctx.values` narrows to the
  options of the command being run: `oneOf` choices stay literal unions,
  `IsPresent` drops absent optional keys, and compile-time type tests plus the
  public API snapshot keep the surface honest. The Rust port verifies values
  at parse time instead; these type-level guarantees stay TypeScript-only.
- **Asynchronous by design.** `run`, hooks and prompts are `async`, so an
  awaited `fetch` or database call fits straight into a command body.
- **Dynamic plugins.** A plugin can contribute commands, global options,
  messages and completion providers, rewrite `argv`, and hook into the run
  lifecycle — with typed settings through `definePlugin`. Contributions are
  plain objects: no trait impls and no code generation.
- **Regular-expression patterns.** `.pattern(/…/)` validates values with a
  `RegExp`. The zero-dependency Rust build has no regex engine and takes a
  predicate instead.
- **No build step.** Run the CLI straight under Node with type stripping;
  iterate without compiling anything.
- **Runs where Node runs.** One declaration drives parsing, validation, help
  and exit codes on any platform Node supports, with no build step for the
  CLI itself.

## Package choices

- `@buicl/mini` provides the core parser and command API.
- `@buicl/full` includes prompts, configuration, completion, manpages, rendering,
  and testing helpers.

For the synchronous, single-binary Rust implementation, see the
[Rust documentation](/rust/).
