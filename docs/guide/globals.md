# Global options

Options placed in `defineCli`'s `args` are parsed for every command, including the root. Pass the same table to `withGlobals()` and the global values are typed in `run`'s `values` as well.

```ts
import { arg, defineCli, withGlobals } from "@buicl/full";

const globals = {
  json: arg.boolean({ description: "print raw JSON" }),
  verbose: arg.boolean({ short: "v" }),
} as const;

const cmd = withGlobals(globals);

const cli = defineCli({
  name: "notes",
  args: globals,
  commands: {
    list: cmd({
      args: { limit: arg.number({ default: 20 }) },
      run: ({ values, io }) => {
        // values.limit: number
        // values.json: boolean | undefined
        // values.verbose: boolean | undefined
        io.stdout(`${values.limit}${values.json === true ? " json" : ""}\n`);
      },
    }),
  },
});
```

## Rules

- Only **options** can be global. A positional argument throws at `defineCli` / `withGlobals` time.
- A key / short / long / `--no-` collision with a command-specific argument throws at `defineCli` time.
- Global options also appear automatically in help and shell completion.
- Parsing itself is done by `defineCli`'s `args`. `withGlobals` only flows the types into `run`.

If you declare a command with `command()` without going through `withGlobals`, globals are still passed at runtime, but they don't appear in the type of `values`.

```ts
const cli = defineCli({
  name: "demo",
  args: { json: arg.boolean() },
  commands: {
    // values.json は型に出ない
    plain: command({ run: ({ values }) => {} }),
    // values.json が型に出る
    typed: cmd({ run: ({ values }) => {} }),
  },
});
```
