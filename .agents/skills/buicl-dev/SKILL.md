---
name: buicl-dev
description: When developing, refactoring, testing or documenting code in the buicl repository (zero-dependency TypeScript CLI toolkit, pnpm workspace)
---

# buicl development

## When to Use

- Writing or changing TypeScript in this repository
- Adding a feature package or a new module under `packages/*/src`
- Adding or fixing tests
- Updating docs that describe behavior
- Before handing work off to `buicl-commit`, `buicl-pr` or `buicl-review`

## Repository map

- `packages/core` - declaration, parser, help, errors, width, IO (`@buicl/core`, also exposes `./internal`)
- `packages/prompt` - interactive prompts
- `packages/config` - config loading, saving, merging (the only `node:fs` user)
- `packages/completion` - shell completion (bash, fish, zsh, powershell)
- `packages/manpage` - man page rendering
- `packages/render` - tables, columns, logger, spinner
- `packages/testing` - `captureIO` and `runCommand` test helpers
- `packages/mini` - published minimal build (core only)
- `packages/full` - published full build, bundles every feature package
- `docs/` - VitePress (English at root, Japanese under `docs/ja`)
- `scripts/agent-docs.mjs` - generates the Markdown shipped inside the published packages
- `vitest.config.ts` - one root config; `projects: ["packages/*"]`
- `hk.pkl` - git hooks (pre-commit eslint, pre-push typecheck+test, commit-msg conventional)
- `justfile` - short aliases for the same commands

Only `@buicl/full` and `@buicl/mini` are published. Every other package is private and bundled into `full`.

## Commands

Run from the repository root:

```sh
pnpm install
pnpm typecheck      # tsc --noEmit across packages
pnpm lint           # eslint . --cache
pnpm test           # vitest run
pnpm test:coverage  # coverage thresholds enforced
pnpm build          # agent-docs, then tsdown for publishable packages
pnpm check          # typecheck + lint + test + build
pnpm docs:dev
pnpm docs:build
```

- Single file: `pnpm exec vitest run packages/core/test/parse.test.ts`
- Single package: `pnpm --filter @buicl/core test`
- Fix lint/format: `pnpm exec eslint . --fix`
- A Nix devShell exists (`direnv` / `use flake`): `nix develop`
- Install hooks once per clone: `hk install`

## Architecture invariants

These come from `docs/guide/design.md`. Do not break them.

- Only `createIO()` and `main()` touch `process`. Everything else is a pure function. `run()` receives an `IO` and returns an exit code; it never calls `process.exit`.
- `help()` is a pure function returning a string. `manpage()` is deterministic and omits the date when `date` is omitted.
- Validate at definition time: duplicate shorts, reserved names, `required`/`default` conflicts, variadic positional placement, global-option collisions throw at `defineCli`/`command` time.
- Zero runtime dependencies. Node standard library only. Do not use `node:util`'s `parseArgs`; the parser is in-house.
- `globals` are declared once in `defineCli`; `commands` may be a builder `(cmd) => ...`. Do not reintroduce double declaration.
- Plugins extend declarations (`plugins` on `defineCli`); hooks (`beforeRun`/`afterRun`/`onError`) remain the lifecycle extension point. Nothing is imported dynamically.
- Only the config subpath imports `node:fs`.
- Argument specs are plain data, with `arg.custom` as the one deliberate exception (it carries a `parse` function).

## Code conventions

- TypeScript strict. `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `noUnusedLocals`, `noUnusedParameters`, `verbatimModuleSyntax`, `moduleResolution: bundler`.
- Relative imports include the `.ts` extension (`allowImportingTsExtensions`).
- Use `import type` for type-only imports.
- Formatting is ESLint (`@stylistic`): 2-space indent, double quotes, semicolons, 100-column width. Never hand-format against it.
- Prefer inference, keep the public API surface narrow, export types explicitly.
- Comments are purposeful and in English.

## Testing

- Vitest. Tests live in `packages/*/test/*.test.ts`.
- `run()` takes an `IO`, so tests need no process mocks: use `captureIO` from `@buicl/core` (or `@buicl/full/testing`).
- Add a focused regression test with every behavior change. Verify the test fails before the fix.
- Coverage thresholds (statements 91 / branches 84 / functions 92 / lines 92) are just below measured values; a drop usually means missing behavior, not a number to lower.
- The public export names are pinned by `packages/full/test/api-snapshot.json`. Update intentionally with `UPDATE_API_SNAPSHOT=1 pnpm --filter @buicl/full test` and review the diff.

## Docs

- Keep the English page and its Japanese counterpart under `docs/ja/` in sync when behavior changes.
- `scripts/agent-docs.mjs` generates `llms.txt`, `llms-full.txt`, `AGENTS.md` and `docs/*.md` inside the published packages. These are gitignored: never edit them by hand. Run `pnpm agent-docs` after docs changes (`pnpm build` does it automatically).

## Pitfalls

- `pnpm --filter` resolves package names, not directory names. The root package is named `buicl`; the workspace package in `packages/full` is `@buicl/full`.
- Linting is ESLint. Any biome-based advice is stale for this repo.
- Do not commit `packages/*/dist`, `coverage`, or generated agent docs.
- Do not add runtime dependencies or dynamic imports in core.
- Bit operations on text (ANSI/C1 sanitizing, display width, shell escaping) are security-sensitive; treat changes there as such.
- `Intl.Segmenter` is the hottest path in `displayWidth`. Keep it lazily created and keep the ASCII fast path.
