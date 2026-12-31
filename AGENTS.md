# AGENTS.md

Guidance for AI agents working in this repository.

## Project

`buicl` is a zero-dependency, type-safe CLI toolkit for TypeScript. You declare a
command tree once, and parsing, validation, help, and exit codes all derive from
that declaration.

- Node.js >= 22, ESM only, `type: "module"`.
- pnpm workspace (`pnpm-workspace.yaml`: `packages/*` and `docs`).
- No runtime dependencies. Node standard library only.

## Commands

Run from the repository root:

```sh
pnpm install       # install workspace deps
pnpm typecheck     # tsc --noEmit across packages
pnpm lint          # eslint .
pnpm test          # vitest run across packages
pnpm test:coverage # same run with coverage thresholds enforced
pnpm build         # tsdown (ESM + d.ts) for publishable packages
pnpm docs:dev      # VitePress docs dev server
pnpm docs:build    # build docs
```

Format/lint fixes: `pnpm exec eslint . --fix`

A Nix devShell is available (`direnv`/`use flake`): `nix develop`.

Git hooks are managed by hk: run `hk install` once per clone; the steps live in
`hk.pkl`.

## Layout

```
packages/
  core/        # @buicl/core        declaration, parser, help, errors, width, IO
  prompt/      # @buicl/prompt      interactive prompts
  config/      # @buicl/config      config file loading, saving and merging
  completion/  # @buicl/completion  shell completion (bash, fish, zsh, powershell)
  manpage/     # @buicl/manpage     man page rendering
  render/      # @buicl/render      tables, columns, logger, spinner
  testing/     # @buicl/testing     captureIO and runCommand test helpers
  mini/        # @buicl/mini        published minimal build (core only)
  full/        # @buicl/full        published full build; bundles every feature package
docs/          # VitePress docs (English at root, Japanese under docs/ja)
```

Each package has `src/`, `test/`, `tsconfig.json`, and a `package.json`.
`@buicl/core` also exposes `./internal` (`src/internal.ts`) for sibling packages.
Feature packages are private and bundled into `@buicl/full`; only `@buicl/full`
and `@buicl/mini` are published.

## Code conventions

- TypeScript, strict mode. `tsconfig.base.json` enables `noUncheckedIndexedAccess`,
  `exactOptionalPropertyTypes`, `noImplicitOverride`, `noUnusedLocals`,
  `noUnusedParameters`, `verbatimModuleSyntax`, and `moduleResolution: bundler`.
- Relative imports include the `.ts` extension (`allowImportingTsExtensions`).
  Use `import type` for type-only imports (`verbatimModuleSyntax`).
- Formatting is ESLint (@stylistic): 2-space indent, double quotes, semicolons,
  100-column line width. Do not hand-format against it.
- Prefer type inference and narrow public API surface; export types explicitly.
- Keep comments purposeful and in English, matching the existing source.

## Design rules (from docs/guide/design.md)

- Only `createIO()` and `main()` touch `process`. Everything else is a pure
  function; `run()` receives an `IO` and returns an exit code (never calls
  `process.exit`).
- `help()` is a pure function returning a string; `manpage()` is deterministic.
- Validate at definition time: invalid declarations (duplicate shorts, reserved
  names, `required`/`default` conflicts, bad variadic placement) throw at
  `defineCli`/`command` time.
- Globals are declared once as `defineCli`'s `globals`; `commands` may be a
  builder `(cmd) => ...` so every `run` sees their types. Do not reintroduce the
  old double declaration.
- Stay zero-dependency. Do not add runtime dependencies or use `node:util`
  `parseArgs`; the parser is in-house.
- Plugins extend declarations (`plugins` on `defineCli`); hooks
  (`beforeRun`/`afterRun`/`onError`) remain the lifecycle extension point.
  Nothing is loaded dynamically: keep the core free of filesystem access.
- TypeScript is the reference implementation: type-level features (`IsPresent`,
  literal `oneOf` choices, `Values<A>` narrowing) are deliberately not ported.
  The Rust port under `rust/` targets behavioral parity (help, errors, exit
  codes), not API mirroring; each side keeps its own idioms.

## Testing

- Vitest. Tests live in `packages/*/test/*.test.ts`.
- `run()` returns an exit code and takes an `IO`, so tests need no process mocks;
  use `captureIO` from `@buicl/full/testing`/`@buicl/core`.
- Add a focused test with each behavior change. Run `pnpm test` plus
  `pnpm typecheck` and `pnpm lint` before finishing.

## Docs

- User-facing docs live in `docs/` (VitePress). Keep the English page and the
  Japanese counterpart under `docs/ja/` in sync when changing documented
  behavior.
- `scripts/agent-docs.mjs` generates the Markdown shipped inside `@buicl/full`
  and `@buicl/mini` (`llms.txt`, `llms-full.txt`, `AGENTS.md`, `docs/*.md`) from
  `docs/`. Run `pnpm agent-docs` after changing docs; `pnpm build` runs it
  automatically. Generated files are gitignored - never edit them by hand.

## Releases

- Published packages: `@buicl/full` and `@buicl/mini` (others are private).
- npm release: push a `v*` tag on `main` HEAD. `release.yml` sets the version,
  runs lint/typecheck/test/build, and publishes via npm Trusted Publishing.
- crates.io release: the `buicl` crate under `rust/` keeps its own 0.1.x line.
  Push a `rust-vX.Y.Z` tag on `main` HEAD; `release-rust.yml` rewrites the
  version in `rust/crates/buicl/Cargo.toml` and `rust/Cargo.lock`, runs the Rust
  checks, commits the bump back, and publishes via crates.io Trusted Publishing
  (OIDC). A `CARGO_REGISTRY_TOKEN` secret overrides OIDC (first-publish
  bootstrap); the Trusted Publisher must allow workflow `release-rust.yml`.
- Do not bump versions or tag manually unless asked.

## Git

- Conventional Commits are used (`feat:`, `fix:`, `chore:`, `docs:`, ...).
- Do not commit, push, or tag unless the user asks.

## Editing this file

Keep it short and operational. Update it when commands, layout, or conventions
change.
