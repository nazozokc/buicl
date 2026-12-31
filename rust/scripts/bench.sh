#!/usr/bin/env bash
# Run the parse+run / help micro-benchmark on both implementations and print
# a comparison table. Zero dependencies beyond node and cargo.
set -euo pipefail
cd "$(dirname "$0")/.." || exit 1

ITERS="${1:-10000}"
ts_out=$(mktemp)
rs_out=$(mktemp)
trap 'rm -f "$ts_out" "$rs_out"' EXIT

echo "TypeScript ($ITERS iterations)..." >&2
node --experimental-strip-types parity/ts/bench.ts "$ITERS" >"$ts_out"

echo "Rust ($ITERS iterations, release)..." >&2
rustup run stable cargo build --quiet --release --example bench -p buicl 2>/dev/null \
  || cargo build --quiet --release --example bench -p buicl || exit 1
./target/release/examples/bench "$ITERS" >"$rs_out"

paste "$ts_out" "$rs_out" \
  | sed -E 's/^([a-z]+): [0-9]+ iterations, ([0-9]+) ns\/op	([a-z]+): [0-9]+ iterations, ([0-9]+) ns\/op$/\1 \2 \4/' \
  | awk 'BEGIN { printf "%-10s %16s %16s %10s\n", "workload", "TypeScript", "Rust", "speedup" }
         { printf "%-10s %11d ns/op %11d ns/op %9.1fx\n", $1, $2, $3, $2 / $3 }'
