# otenki

`examples/otenki.ts` is a small CLI written with buicl alone. It exercises positional arguments, variadic positional arguments, numeric options, enums with defaults, negation, and nested groups.

```ts
#!/usr/bin/env node
import { arg, command, defineCli, main, UsageError, withGlobals } from "@buicl/full";

const globals = { json: arg.boolean({ description: "print raw JSON" }) } as const;
const cmd = withGlobals(globals);

const cli = defineCli({
  name: "otenki",
  version: "0.3.2",
  description: "view weather for any place on earth from the terminal",
  args: globals,
  commands: {
    today: cmd({
      description: "current weather",
      args: {
        location: arg.positional({ multiple: true, description: "place name or lat lon pair" }),
      },
      run: ({ values, io }) => {
        const place = values.location.join(" ");
        if (values.json === true) {
          io.stdout(`${JSON.stringify({ place, weather: "sunny", celsius: 21 })}\n`);
          return;
        }
        io.stdout(`${place}: sunny, 21°C\n`);
      },
    }),
    weekly: cmd({
      description: "7 day forecast",
      args: {
        location: arg.positional({ multiple: true, description: "place name or lat lon pair" }),
      },
      run: ({ values, io }) => {
        const place = values.location.join(" ") || "(configured location)";
        io.stdout(`${place}: 7 days of sunshine\n`);
      },
    }),
    locate: command({
      description: "resolve a place name to latitude and longitude",
      args: {
        place: arg.positional({ description: "place name" }),
        all: arg.boolean({ description: "list every candidate" }),
        limit: arg.number({ short: "n", default: 1, min: 1, description: "how many candidates" }),
      },
      run: ({ values, io }) => {
        io.stdout(
          `${values.place} → 35.68, 139.76 (${values.all === true ? "all" : values.limit})\n`,
        );
      },
    }),
    cache: command({
      description: "manage the place name cache",
      args: { clear: arg.boolean({ description: "drop every cached lookup" }) },
      run: ({ values }) => {
        if (values.clear !== true) throw new UsageError("--clear を指定してください");
      },
    }),
    config: command({
      description: "inspect the configuration",
      commands: {
        show: command({
          description: "print the current configuration",
          run: ({ io }) => io.stdout("{}\n"),
        }),
      },
    }),
  },
  footer: ["Set a default location in $XDG_CONFIG_HOME/otenki/config.json."],
});

await main(cli);
```

## Highlights

### Global options

```ts
const globals = { json: arg.boolean({ description: "print raw JSON" }) } as const;
const cmd = withGlobals(globals);
```

`defineCli({ args: globals })` handles parsing and help, while `withGlobals(globals)` flows the type of `values.json` into `run`. `today` and `weekly` use `cmd()`, whereas commands that don't use the globals, such as `locate`, use `command()`.

### Variadic positional arguments

```ts
location: arg.positional({ multiple: true })
```

`values.location` is always `string[]` (at minimum `[]`). Both `"tokyo"` and `"35.68 139.76"` are accepted by the same argument and combined with `join(" ")`.

### Defaults and validation

```ts
limit: arg.number({ short: "n", default: 1, min: 1 })
```

The type of `values.limit` is `number` (no `undefined`). A value below `min: 1` produces an `InvalidValueError`-equivalent error at parse time.

### Application errors

```ts
if (values.clear !== true) throw new UsageError("--clear を指定してください");
```

`UsageError` is reported with exit code 2, and if you don't pass a `hint`, ``Run `otenki help` for usage.`` follows.

### Nesting and footer

`config show` is a two-level command. The lines in `footer` are shown at the end of the root help.

## Example runs

```console
$ node examples/otenki.ts today tokyo
tokyo: sunny, 21°C
$ node examples/otenki.ts today tokyo --json
{"place":"tokyo","weather":"sunny","celsius":21}
$ node examples/otenki.ts locate tokyo -n 3
tokyo → 35.68, 139.76 (3)
$ node examples/otenki.ts cache
✗ --clear を指定してください
Run `otenki help` for usage.
$ node examples/otenki.ts config show
{}
$ node examples/otenki.ts --help
```

The source is available at [`examples/otenki.ts`](https://github.com/nazozokc/buicl/blob/main/packages/full/examples/otenki.ts) in the repository.
