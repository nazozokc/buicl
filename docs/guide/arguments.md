# Arguments

Arguments are declared with `arg` builders. The return value is a plain object (spec), so hand-written specs and builder results are interchangeable.

## Builders

| Builder | Value type | CLI notation |
| --- | --- | --- |
| `arg.string({...})` | `string` / `string[]` | `--name <value>` |
| `arg.number({...})` | `number` / `number[]` | `--name <value>` (numeric validation) |
| `arg.boolean({...})` | `boolean` | `--name` / `--no-name` |
| `arg.oneOf([...], {...})` | `"a" \| "b"` | `--name <value>` (enum validation) |
| `arg.positional({...})` | `string` / `string[]` | `<file>` / `[<file>...]` |

`arg.oneOf` also has an alias, `arg.enum`.

## Common options

`description`, `short`, `multiple`, `required`, and `default` are shared by every builder (note that `multiple` means something different outside positional arguments).

- `number` has `min` / `max`
- `string` and `oneOf` have `choices` (for `oneOf`, pass them as the first argument)
- `boolean` accepts `negatable: false` to forbid `--no-`

Keys are automatically converted from **camelCase** to **kebab-case** flags (`dryRun` → `--dry-run`).

```ts
const args = {
  out: arg.string({ short: "o", description: "output file" }),
  port: arg.number({ default: 8080, min: 1, max: 65535 }),
  mode: arg.oneOf(["dev", "prod"], { default: "dev" }),
  force: arg.boolean({ negatable: false }),
  files: arg.positional({ multiple: true }),
};
```

## `Values<typeof args>`

The type of `values` is derived from the declaration.

```ts
const args = {
  file: arg.positional(),                          // 必須 → string
  out: arg.string(),                               // 任意 → string | undefined
  port: arg.number({ default: 8080 }),              // → number
  mode: arg.oneOf(["dev", "prod"], { default: "dev" }), // → "dev" | "prod"
  tags: arg.string({ multiple: true }),             // → string[] | undefined
  rest: arg.positional({ multiple: true }),         // → string[]
};
```

Rules:

- A `default` removes `undefined` from the output type
- `required: true` makes the value required in the same way
- Positional arguments are optional only when `required: false`. A `multiple` positional is always an array (at minimum `[]`)
- `multiple: true` produces an array of values
- A `string` with `choices` is narrowed to a literal union

## Parsing rules

| Form | Meaning |
| --- | --- |
| `--name value` | Takes a value (consumed unless it looks like a flag; negative numbers count as values) |
| `--name=value` | Takes a value (an empty string is valid) |
| `--no-name` | Sets a boolean to `false` (rejected if `negatable: false`) |
| `-n value` | Short option |
| `-n=value` | Short option with an inline value |
| `-nvalue` | Attached value for a short option that takes one |
| `-abc` | Bundle of booleans. A value-taking option may come last |
| `-33.86` | A positional argument if it isn't a known short option (e.g. a negative latitude) |
| `--` | Everything after it goes to `rest` |

Unknown flags suggest the closest candidate by Levenshtein distance.

```console
$ app --prot 8080
✗ unknown option '--prot' — did you mean '--port'?
Run `app help` for usage.
```

## Handling positional arguments

- Declared positionals are consumed in declaration order
- Tokens beyond the declared positionals go into `RunContext.positionals`
- A `multiple` positional can only be placed last (otherwise it throws at definition time)
- Everything after `--` is left unparsed and goes into `RunContext.rest`

## Passthrough

A command declared with `passthrough: true` accepts unknown options instead of failing. This is for wrappers that forward flags to another program.

```ts
const run = command({
  passthrough: true,
  run: ({ passthrough }) => {
    // passthrough: ["--unknown", "-x", "--flag=1"]
  },
});
```

- Unknown long and short options are collected verbatim in `RunContext.passthrough`, in the order typed
- A standalone `--foo` does not consume the next token; `--foo=bar` stays one token
- An unknown short bundle is kept whole (`-vz`), so known booleans inside it are not applied
- Unknown command names still fail
- Tokens after `--` stay in `RunContext.rest`, separate from `passthrough`
