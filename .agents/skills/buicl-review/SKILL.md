---
name: buicl-review
description: When reviewing changes or self-checking work in the buicl repository
---

# Reviewing in buicl

Base context: `../buicl-dev/SKILL.md`.

## When to Use

- Reviewing a diff, a PR or your own changes before finishing

## Output format

Report concrete findings only:

```
severity (blocker | major | minor)  file:line  problem  -> suggested fix
```

No praise, no restating the diff, no style nits that ESLint already enforces.

## Checklist

### Correctness and invariants

- `run()` never calls `process.exit` and never touches `process`; `IO` is injected.
- `help()` stays pure and returns a string; `manpage()` stays deterministic.
- Invalid declarations are rejected at `defineCli`/`command` time, not at runtime.
- Exit codes are returned as `0 | 1 | 2` through the existing path.

### Zero-dependency boundary

- No new entries in `dependencies`/`peerDependencies`; do not import `node:util`'s `parseArgs`.
- `node:fs` only in the config module.
- No dynamic imports in core; plugins must extend declarations, not the runtime.

### Public API and compatibility

- Changes to exports from `@buicl/full`, its subpaths or `@buicl/mini`: is the API snapshot updated intentionally?
- Every removal is recorded in `CHANGELOG.md`; deprecated API stays for at least one minor release.
- Docs updated in both English and `docs/ja/`.

### Tests

- New behavior has a focused test that fails without the change.
- Edge cases: empty input, `--`, bundled shorts, `--no-x`, variadic positionals, env fallback, multiple options.
- Coverage threshold still passes; no lowered thresholds.

### Security-sensitive code

Text handling deserves extra scrutiny:

- ANSI/C1 sanitizing (`core/src/util.ts`) covers `\u001b` and `\u0080-\u009f`.
- Shell completion escaping for bash, zsh and fish quotes every declared value.
- roff/manpage output escapes text before emitting requests.
- Config merging rejects `__proto__` keys and uses own-property checks.

### Performance

- `displayWidth` / `wrapText`: keep the ASCII fast path and lazy `Intl.Segmenter` creation.
- No work moved onto module load that can be deferred.

### Style

- ESLint owns formatting. Do not request manual reformatting; run `pnpm exec eslint . --fix` instead.
- Comments in English, purposeful, not restating the code.
