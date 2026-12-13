# Getting Started

buicl is a zero-dependency, type-safe CLI toolkit. Declare your command tree once, and parsing, validation, help, and exit codes all derive from that declaration.

## Requirements

- Node.js 22 or later
- ESM only (`"type": "module"`)

## Installation

```sh
pnpm add @buicl/full
```

The same package name works with npm / yarn / bun.

`@buicl/mini` is the core-only build: declaration, parsing, routing, help and exit codes. Use it when you don't need prompts, configuration, completion or manpages.

## Minimal CLI

```ts
import { arg, command, defineCli, main } from "@buicl/full";

const cli = defineCli({
  name: "greet",
  version: "0.1.0",
  description: "greet someone",
  commands: {
    hello: command({
      description: "greet one person",
      args: {
        name: arg.positional({ description: "who to greet" }),
        loud: arg.boolean({ short: "l", description: "shout" }),
      },
      run: ({ values, io }) => {
        const greeting = `hello ${values.name}`;
        io.stdout(`${values.loud === true ? greeting.toUpperCase() : greeting}\n`);
      },
    }),
  },
});

await main(cli);
```

`values.name` is inferred as `string` and `values.loud` as `boolean | undefined`. Change the declaration and both the types and the help follow.

## Running it

```console
$ greet hello world
hello world
$ greet hello world -l
HELLO WORLD
$ greet hello
✗ missing required argument '<name>'
Run `greet help` for usage.
$ greet --help
greet 0.1.0
...
$ greet --version
0.1.0
```

`main(cli)` assigns the exit code returned by `cli.run()` to `process.exitCode`. It never calls `process.exit`, so buffered output is flushed too.

## Next steps

- Declaring and nesting commands: [Commands](/guide/commands)
- Argument types and validation: [Arguments](/guide/arguments)
- Help, exit codes, and errors: [Help and Errors](/guide/help-and-errors)
