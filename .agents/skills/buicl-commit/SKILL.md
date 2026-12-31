---
name: buicl-commit
description: When the user explicitly asks to commit changes in the buicl repository
---

# Committing in buicl

Base context: `../buicl-dev/SKILL.md`.

## When to Use

- The user explicitly asks to commit (and only then)

Never commit, push or tag on your own initiative.

## Before committing

1. Inspect the work: `git status`, `git diff`, `git log --oneline -20` (match the existing message style).
2. Run the full local gate:

   ```sh
   pnpm typecheck && pnpm lint && pnpm test
   ```

   These are the same checks the hk `pre-push` hook runs. Catching failures now is cheaper.
3. Stage only the files that belong to the change:
   - Never stage `packages/*/dist`, `coverage`, `docs/.vitepress/dist`, `docs/.vitepress/cache`, or generated agent docs (`llms.txt`, `llms-full.txt`, package `AGENTS.md`, generated `docs/*.md`).
   - Do not stage unrelated edits.

## Message format

Conventional Commits, enforced by the hk `commit-msg` hook:

```
<type>(<scope>): <summary>

<body: why, not what>

<footer: refs, breaking changes>
```

- Types: `feat`, `fix`, `chore`, `docs`, `refactor`, `test`, `perf`, `build`, `ci`.
- Scope is the affected package or area: `core`, `prompt`, `config`, `completion`, `manpage`, `render`, `testing`, `mini`, `full`, `docs`, `release`.
- Summary is imperative, lowercase, no trailing period, under ~72 characters.
- Breaking changes: `feat(core)!: ...` plus a `BREAKING CHANGE:` footer. Minor releases may break the public API; record every removal in `CHANGELOG.md`.

Examples:

```
fix(core): route typed options to the default command
feat(prompt): add number prompt with min and max
docs(guide): explain plugin ordering
```

## After committing

- Do not push unless the user asks. If asked, never force-push a shared branch.
- Do not tag. Releases are driven by pushing a `v*` tag on `main` HEAD.
