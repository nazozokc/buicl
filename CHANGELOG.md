# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project aims
at [Semantic Versioning](https://semver.org/) from 1.0 on. Releases before
0.9.1 are listed on [GitHub Releases](https://github.com/nazozokc/buicl/releases).

## Unreleased

### Added

- A Rust port of the core toolkit under `rust/` (crate `buicl`, not yet
  published): the same declaration builder, definition-time validation,
  parse pipeline, help rendering, English/Japanese message catalogs, plugins
  and hooks, with zero runtime dependencies. Phase 1 covers the
  `@buicl/mini`-equivalent core (also the default-features-off build);
  completion, manpage, config, prompt and render land in later phases.
  Differences from the TS API: the run/hooks surface is synchronous,
  arguments carry a pattern predicate instead of a `RegExp`, and values are
  read through typed getters. `rust/scripts/parity.sh` diffs a demo CLI's
  output between the two implementations.
- A plugin system for `defineCli`: a plugin can contribute commands, global
  options, messages, footer lines, completion providers and a manpage renderer,
  rewrite `argv` before parsing, inspect or replace the parse result, and hook
  into the run lifecycle. Per-plugin settings are passed with `pluginSettings`.
- Plugin extensions: `setup` can return runtime hooks for behavior that depends
  on settings, `requires` declares a dependency on an earlier plugin, command
  contributions accept a builder over the global options, and `afterRun`
  receives the command's `RunOutcome` (`{ result }` or `{ error }`).
- `definePlugin` for typed plugin settings, `Cli.plugins` for the applied plugin
  names, and a richer `PluginCliInfo` (aliases, hidden and deprecation flags,
  examples, default command and whether each command has a `run`).
- Root Vitest project configuration that runs every workspace package and
  enforces coverage thresholds, plus a CI coverage job.
- Smoke tests for `@buicl/mini` that check the core re-exports and run a CLI
  through the mini entry point.
- Keypress parsing tests for prompts: CSI/SS3 sequences, control keys, Alt
  prefixes, escape sequences and UTF-8 characters split across chunks.
- A public API snapshot for `@buicl/full` and its subpaths, and compile-time
  type tests for core and full.
- A documented stability policy for the pre-1.0 period.
- The `@buicl/full/chat` subpath (also `@buicl/chat`): an inline, AI-agent-style conversation UI with Markdown rendering, token streaming, tool-call cards, slash commands with history and a multi-line composer. Pure renderers, the reducer, composer key mapping, built-in commands and a default theme are exported. The Rust `chat` feature separately provides Rust-native conversation state, command matching, composer key mapping and terminal renderers.

## v0.9.1 (2026-12-15)

### ✨ Features

- Extend help and manpage output with aliases, deprecation markers, examples
  and footers ([`35988eb`](https://github.com/nazozokc/buicl/commit/35988eb)).
- Extend the render, config and testing helpers, including table wrapping,
  configuration saving and merging, `promptStreams` and `helpSnapshot`
  ([`fd78d89`](https://github.com/nazozokc/buicl/commit/fd78d89)).

### 🐛 Bug Fixes

- Split `XDG_CONFIG_DIRS` with the platform delimiter
  ([`8b2f717`](https://github.com/nazozokc/buicl/commit/8b2f717)).
- Harden prompt escape handling, width measurement and deprecation warnings
  ([`72ba3f2`](https://github.com/nazozokc/buicl/commit/72ba3f2)).

### 📦 Full Changelog

**Full Changelog**: https://github.com/nazozokc/buicl/compare/v0.9.0...v0.9.1
