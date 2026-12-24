#!/usr/bin/env bash
# Diff the Rust parity demo against the TypeScript one, case by case.
# Exit 0 when stdout, stderr and exit code match for every case.
set -u
cd "$(dirname "$0")/.." || exit 1

rustup run stable cargo build --quiet --example parity -p buicl 2>/dev/null \
  || cargo build --quiet --example parity -p buicl || exit 1
RS=target/debug/examples/parity
TS_SCRIPT=parity/ts/main.ts

# Each case is one argv line (space-separated; no quoting needed by design).
cases=(
  "--help"
  "serve --help"
  "tag --help"
  "tag add --help"
  "serve"
  "serve -p 8080 --mode=prod -vvv a.txt b.txt"
  "serve --port abc"
  "serve --port 0"
  "serve --mode staging"
  "serve --prt 1"
  "serv"
  "tag"
  "tag add"
  "tag add v1 --no-force"
  "--version"
  "help serve"
  "tag help add"
  "serve --port"
  "serve --unknown=3"
  "--no-color serve"
  "serve -- --literal"
  "gen-shell bash"
  "gen-shell zsh"
  "gen-shell fish"
  "gen-shell powershell"
  "gen-shell tcsh"
  "completion bash"
  "completion"
  "completion tcsh"
  "manpage"
  "render-demo"
)

failures=0
for c in "${cases[@]}"; do
  # shellcheck disable=SC2086
  rs_out=$("$RS" $c 2>/tmp/parity-rs.err); rs_code=$?
  rs_err=$(cat /tmp/parity-rs.err)
  # shellcheck disable=SC2086
  ts_out=$(node --experimental-strip-types "$TS_SCRIPT" $c 2>/tmp/parity-ts.err); ts_code=$?
  ts_err=$(cat /tmp/parity-ts.err)

  if [ "$rs_out" != "$ts_out" ] || [ "$rs_err" != "$ts_err" ] || [ "$rs_code" != "$ts_code" ]; then
    failures=$((failures + 1))
    echo "FAIL: $c (rs code=$rs_code ts code=$ts_code)"
    diff <(printf '%s\n%s\n' "$ts_out" "$ts_err") <(printf '%s\n%s\n' "$rs_out" "$rs_err") | head -20
  else
    echo "ok: $c"
  fi
done

if [ "$failures" -gt 0 ]; then
  echo "parity: $failures case(s) differ"
  exit 1
fi
echo "parity: all cases match"
