# Design principles

## Plugins extend declarations, not the runtime

A plugin is a plain object listed in `CliConfig.plugins`; nothing is imported dynamically, so the core still never touches the filesystem. At definition time a plugin can add commands and global options, override messages and footer lines, chain completion providers and contribute a manpage renderer. At run time it can rewrite `argv` before parsing, inspect or replace the parse result, and hook into `beforeRun` / `afterRun` / `onError`.

Hooks remain the extension point for applications that do not need a plugin: a plugin is a reusable bundle of the same pieces, applied in declaration order with the application's own hooks outermost.

## Only `createIO()` and `main()` touch `process`

Everything else is a pure function. `run()` receives an `IO` and simply returns an exit code. It doesn't call `process.exit`, for output flushing and testability.

## The configuration loader is a subpath

JSON configuration lives in `@buicl/full/config`. This is the only module that imports `node:fs`, so a CLI that doesn't use configuration never loads the filesystem API. YAML / TOML parsers are incompatible with "zero dependencies", so they are not bundled.

## Prefer validation at definition time

Duplicate shorts, reserved names, contradictions between `required` and `default`, the position of variadic positional arguments, collisions with global options, and the like all throw at `defineCli` / `command` time. The goal is to reduce the mistakes you would otherwise discover only at runtime.

## Determinism

- `help()` is a pure function that returns a string
- `manpage()` omits the date when `date` is omitted
- Output depends only on the declarations you provide

## Stability

buicl is pre-1.0. The public API is the set of exports from the published entry points: `@buicl/full` (plus its `config`, `prompt`, `render`, `completion`, `manpage` and `testing` subpaths) and `@buicl/mini`. Private `@buicl/*` packages are internal.

- Patch releases never break the public API.
- Minor releases may break it; every removal is recorded in `CHANGELOG.md`.
- Deprecated API stays available for at least one minor release after it is marked deprecated.
- The export names are pinned by `packages/full/test/api-snapshot.json`, so an accidental removal fails the test suite.
- 1.0 freezes the surface; from then on semantic versioning applies strictly.

## Zero dependencies

It doesn't use `node:util`'s `parseArgs` either, because that can't handle subcommands, bundled short options, or `--no-x`. The parser is implemented in-house, and tests guard that part.

## Specs are data, with one deliberate exception

Argument specs are plain objects, so a declaration can be built, inspected or serialised. `arg.custom` is the one exception: it carries a `parse` function. It exists because a closed set of built-in types would either grow forever or force users into `as` casts; the rest of the toolkit still treats the spec uniformly.

## Inheritance is scoped, not global

`globals` are shared by every command; a parent command's arguments are inherited only by its own descendants. That keeps `--verbose` on `remote` from leaking into an unrelated subtree, while giving each subtree the ergonomics of globals.
