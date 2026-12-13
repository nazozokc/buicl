# Global options

Options placed in `defineCli`'s `globals` are parsed for every command, including the root. When `commands` is a builder, its `cmd` argument is `command` bound to `globals`, so the global values are typed in `run`'s `values` as well.

```ts
import { arg, defineCli } from "@buicl/full";

const cli = defineCli({
  name: "notes",
  globals: {
    json: arg.boolean({ description: "print raw JSON" }),
    verbose: arg.boolean({ short: "v" }),
  },
  commands: (cmd) => ({
    list: cmd({
      args: { limit: arg.number({ default: 20 }) },
      run: ({ values, io }) => {
        // values.limit: number
        // values.json: boolean | undefined
        // values.verbose: boolean | undefined
        io.stdout(`${values.limit}${values.json === true ? " json" : ""}\n`);
      },
    }),
  }),
});
```

## Rules

- Only **options** can be global. A positional argument throws at `defineCli` time.
- A key / short / long / `--no-` collision with a command-specific argument throws at `defineCli` time.
- Global options also appear automatically in help and shell completion.
- Parsing itself is done by `defineCli`'s `globals`. The builder only flows the types into `run`.

`commands` can also be a plain object. Globals are still passed at runtime, but `run`'s `values` does not show them unless the command was declared through the builder.

```ts
const cli = defineCli({
  name: "demo",
  globals: { json: arg.boolean() },
  commands: {
    // values.json is not typed
    plain: command({ run: ({ values }) => {} }),
  },
});
```

A global applies to **every** command. For options shared by one subtree only, use a parent command's `commands` builder instead: see [Inheriting a parent's options](/guide/commands#inheriting-a-parent-s-options).
