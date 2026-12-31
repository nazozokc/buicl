# Contributing to buicl

Thanks for your interest. Bug reports, feature proposals, documentation fixes, and pull
requests are all welcome.

`buicl` is a zero-dependency, type-safe CLI toolkit for TypeScript: you declare a command
tree once, and parsing, validation, help, and exit codes all derive from that declaration.
It is a pnpm workspace of packages under `packages/`.

## Requirements

- Node.js 22 or later (CI runs 22, 24, and 26 on Linux, plus 24 on macOS and Windows)
- pnpm 12 (the repository pins `packageManager` in `package.json`)
- Optional: Nix with flakes enabled (`nix develop` gives you the full devShell)

## Setup

```sh
pnpm install
hk install   # installs the git hooks for this clone
```

The hooks run ESLint on staged files (pre-commit), type-check and test (pre-push), and
enforce Conventional Commits on the commit message. The configuration lives in `hk.pkl`.

If you use `direnv`, the flake devShell loads automatically after `direnv allow`.

## Common commands

Run these from the repository root.

| Command             | What it does                                                  |
| ------------------- | ------------------------------------------------------------- |
| `pnpm typecheck`    | `tsc --noEmit` across every package                           |
| `pnpm lint`         | ESLint (also checks formatting)                                |
| `pnpm test`         | Vitest across every package                                   |
| `pnpm test:coverage` | The same run with coverage thresholds enforced                |
| `pnpm build`        | `tsdown` (ESM + `.d.ts`) for the publishable packages         |
| `pnpm docs:dev`     | VitePress docs dev server                                     |
| `pnpm docs:build`   | Build the docs site                                           |
| `pnpm check`        | typecheck → lint → test → build, in the order CI runs them     |

`just` wraps the same commands with shortcuts and per-target variants: `just check`,
`just test-file packages/core/test/parse.test.ts`, `just test-package core`,
`just build-package full`, `just fmt` (ESLint `--fix`). Run `just` to list them all.

## Project layout

```
packages/
  core/        # declaration, parser, help, errors, width, IO
  prompt/      # interactive prompts
  config/      # config file loading, saving and merging
  completion/  # shell completion (bash, fish, zsh, powershell)
  manpage/     # man page rendering
  render/      # tables, columns, logger, spinner
  testing/     # captureIO and runCommand test helpers
  mini/        # published minimal build (core only)
  full/        # published full build; bundles every feature package
docs/          # VitePress docs (English at root, Japanese under docs/ja)
```

Only `@buicl/full` and `@buicl/mini` are published. The other packages are private and
bundled into `@buicl/full`. Each package has `src/`, `test/`, `tsconfig.json`, and a
`package.json`.

## Code conventions

- TypeScript in strict mode. `tsconfig.base.json` also enables
  `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`,
  `noUnusedLocals`, `noUnusedParameters`, `verbatimModuleSyntax`, and
  `moduleResolution: bundler`.
- Relative imports include the `.ts` extension. Use `import type` for type-only imports.
- Formatting is enforced by ESLint (`@stylistic`): 2-space indent, double quotes,
  semicolons, 100-column line width. Run `just fmt` instead of hand-formatting.
- Keep runtime dependencies at zero. Do not add packages, and do not use `node:util`'s
  `parseArgs`; the parser is implemented in-house.
- Only `createIO()` and `main()` touch `process`. Everything else is a pure function:
  `run()` receives an `IO` and returns an exit code, never calling `process.exit`.
- Validate at definition time. Invalid declarations should throw at `defineCli` / `command`
  time, not at runtime.
- Keep comments purposeful and in English, matching the existing source.

The full design rationale is in `docs/guide/design.md`.

## Tests

- Tests are Vitest files at `packages/*/test/*.test.ts`.
- Because `run()` takes an `IO` and returns an exit code, tests need no process mocks. Use
  `captureIO` from `@buicl/core` (or `@buicl/full/testing`).
- Add a focused test with every behavior change.
- Before opening a pull request, run `pnpm test`, `pnpm typecheck`, and `pnpm lint` (or
  `just check`).

## Documentation

- User-facing docs live in `docs/` (VitePress). English pages are at the root and the
  Japanese counterparts under `docs/ja/`. When you change documented behavior, keep both in
  sync.
- Markdown shipped inside the published packages (`llms.txt`, `llms-full.txt`, `AGENTS.md`,
  `docs/*.md`) is generated from `docs/` by `scripts/agent-docs.mjs`. Run
  `pnpm agent-docs` after changing docs; `pnpm build` does it automatically. Generated files
  are gitignored, so never edit them by hand.

## Commits and pull requests

- Use [Conventional Commits](https://www.conventionalcommits.org/): `feat:`, `fix:`,
  `docs:`, `chore:`, `test:`, `refactor:`.
- Do not bump versions or create tags. npm releases are driven by pushing a `v*` tag on
  `main` HEAD; the release workflow sets the version, runs the full check, and publishes.
  The `buicl` crate on crates.io keeps its own 0.1.x line and releases from a
  `rust-vX.Y.Z` tag via `release-rust.yml`.
- Do not commit generated output (`dist/`, coverage, generated docs).
- Open the PR against `main`. CI runs lint, typecheck, test (multi-OS, multi-Node), build,
  package, and docs; all of them must pass.

## AI-assisted contributions

AI-assisted contributions are welcome. This repository itself is developed with AI agents,
and ships `AGENTS.md` for them. The same bar applies to everyone: the change must pass
lint, typecheck, and tests, and it will be reviewed by a human before merging. Please
review and understand what you submit, and describe in the PR what was generated versus
what you verified.

## License

By contributing, you agree that your contributions are licensed under the MIT License
(see `LICENSE`).
