---
name: buicl-pr
description: When creating or updating a pull request for the buicl repository with the gh CLI
---

# Pull requests in buicl

Base context: `../buicl-dev/SKILL.md`.

## When to Use

- The user asks to open, update or describe a pull request

## Before opening

1. Branch from `main`; the PR base is `main`.
2. Run the full gate, not just tests:

   ```sh
   pnpm check   # typecheck + lint + test + build
   ```

   If docs changed, also run `pnpm docs:build`.
3. If the public API changed, regenerate and review the snapshot diff:

   ```sh
   UPDATE_API_SNAPSHOT=1 pnpm --filter @buicl/full test
   git diff packages/full/test/api-snapshot.json
   ```
4. Do not bump versions. The release workflow derives the version from the tag.

## Creating

```sh
gh pr create --base main --title "feat(core): ..." --body-file /tmp/opencode/pr.md
```

- Title follows Conventional Commits, same as the commit.
- Keep the branch focused; split unrelated changes.

## PR body template

```markdown
## Summary
- What changed and why

## Changes
- `packages/core/src/...`: ...
- `docs/...`: ...

## Verification
- `pnpm check` (typecheck, lint, test, build)
- `pnpm docs:build` (if docs changed)
- API snapshot diff (if the public API changed)

## Notes
- Breaking changes, follow-ups, migration notes
```

## CI

Workflows in `.github/workflows`: `typecheck.yml`, `lint.yml`, `test.yml` (OS/Node matrix plus a coverage job), `build.yml`, `package.yml`, `docs.yml`. `release.yml` runs only on `v*` tags and requires the tag to be on `main` HEAD, so a PR never publishes.

## Rules

- Do not merge, close or force-push unless the user asks.
- Keep the English and `docs/ja/` pages in sync in the same PR.
