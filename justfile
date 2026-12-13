set shell := ["bash", "-euo", "pipefail", "-c"]

default:
    @just --list

install:
    pnpm install

test *args:
    pnpm test {{args}}

test-watch:
    pnpm -r --filter "./packages/**" exec vitest

typecheck:
    pnpm typecheck

lint:
    pnpm lint

fmt:
    pnpm exec biome check --write .

build:
    pnpm build

check: typecheck lint test build

docs-dev:
    pnpm docs:dev

docs-build:
    pnpm docs:build

release *args:
    pnpx bumpp package.json packages/full/package.json packages/mini/package.json {{args}}
    GITHUB_TOKEN=$(gh auth token) pnpx changelogithub
