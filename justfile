set shell := ["bash", "-euo", "pipefail", "-c"]

alias b := build
alias c := check
alias f := fmt
alias l := lint
alias t := test
alias tc := typecheck

# List recipes.
default:
    @just --list

# Install workspace dependencies.
install:
    pnpm install

# Install exactly what the lockfile pins (what CI does).
install-frozen:
    pnpm install --frozen-lockfile

# Format and apply every safe ESLint fix.
fmt:
    pnpm exec eslint . --fix

# Check formatting and lint without writing.
lint:
    pnpm lint

# Lint one file or directory: just lint-file packages/core/src
lint-file file:
    pnpm exec eslint {{file}}

# Type-check every package.
typecheck:
    pnpm typecheck

# Type-check one package: just typecheck-package core
typecheck-package package:
    pnpm --filter {{package}} typecheck

# Run every package's tests; extra args go to each runner.
test *args:
    pnpm test {{args}}

# Run one package's tests: just test-package core
test-package package *args:
    pnpm --filter {{package}} test {{args}}

# Run one test file.
test-file file:
    pnpm exec vitest run {{file}}

# Re-run tests on change.
test-watch:
    pnpm -r --filter "./packages/**" exec vitest

# Build the publishable packages.
build:
    pnpm build

# Build one package: just build-package full
build-package package:
    pnpm --filter {{package}} build

# Everything CI checks, in CI order.
check: typecheck lint test build

# A fresh, lockfile-exact install followed by the full check.
ci: install-frozen check

# Docs dev server.
docs-dev:
    pnpm docs:dev

# Build the docs site.
docs-build:
    pnpm docs:build

# Preview the built docs site.
docs-preview:
    pnpm docs:preview

# Bump versions and publish the GitHub release.
release *args:
    pnpx bumpp package.json packages/full/package.json packages/mini/package.json {{args}}
    GITHUB_TOKEN=$(gh auth token) pnpx changelogithub

# Remove build outputs and caches.
clean:
    rm -rf packages/*/dist docs/.vitepress/dist docs/.vitepress/cache rust/target

# Rust: format check, clippy, tests (both feature sets).
rs-check:
    cargo fmt --manifest-path rust/Cargo.toml --all --check
    cargo clippy --manifest-path rust/Cargo.toml --workspace --all-targets -- -D warnings
    cargo test --manifest-path rust/Cargo.toml --workspace
    cargo test --manifest-path rust/Cargo.toml --workspace --no-default-features

# Rust: diff the Rust demo CLI against the TypeScript one.
rs-parity:
    bash rust/scripts/parity.sh

# Rust vs TypeScript parse/help micro-benchmark (release build).
rs-bench:
    bash rust/scripts/bench.sh
