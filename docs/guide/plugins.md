# Plugins

A plugin is a plain object that adds to a CLI declaration. It is not loaded from disk or imported dynamically: you assemble the list yourself, so the toolkit stays zero-dependency and the core never touches the filesystem.

```ts
import { arg, command, defineCli } from "@buicl/full";
import type { Plugin } from "@buicl/full";

const plugin: Plugin = {
  name: "greet",
  setup: () => ({
    commands: {
      greet: command({
        args: { name: arg.positional({ required: false }) },
        run: ({ values, io }) => io.stdout(`hello ${values.name ?? "world"}\n`),
      }),
    },
  }),
};

const cli = defineCli({ name: "demo", plugins: [plugin] });
```

## Declaring plugins

`plugins` is an array on the declaration handed to `defineCli`. They run in array order.

- A plugin `name` must be unique; a duplicate throws at definition time.
- `requires` lists plugins that must already be declared before this one. The order is never re-sorted: a requirement on a later or missing plugin throws.
- `setup` runs once, synchronously, before the tree is compiled. It receives the declaration as written and the plugin's own slice of `pluginSettings`.
- Anything `setup` returns is a contribution. Returning nothing is allowed.

Per-plugin settings come from the application, not from the toolkit:

```ts
const cli = defineCli(
  { name: "demo", plugins: [plugin] },
  { pluginSettings: { greet: { style: "fancy" } } },
);
```

`@buicl/full`'s `defineCli` accepts the same second argument. The core does not load configuration itself; use `@buicl/full/config` and pass the loaded object in.

`definePlugin<G, S>()` types that settings slice for `setup`:

```ts
import type { Args } from "@buicl/full";
import { definePlugin } from "@buicl/full";

const greet = definePlugin<Args, { style: "plain" | "fancy" }>({
  name: "greet",
  setup: ({ settings }) => ({
    footer: [`greeting style: ${settings.style}`],
  }),
});
```

Like `command()`, it erases its type parameters on the way out: the returned value is a `Plugin<G>`, so it stays assignable to `CliConfig.plugins`.

## Definition-time contributions

| Field | Effect |
| --- | --- |
| `globals` | Extra CLI-wide options. A key collision with another table is an error. |
| `commands` | Extra commands, or a builder receiving the global options. The declaration's own command wins on a name clash. |
| `messages` | Message overrides, merged key by key over the CLI's own. |
| `footer` | Extra lines at the bottom of the root help. |
| `complete` | Completion provider chained after the CLI's own. |
| `manpage` | Manpage renderer. The last contribution wins over the wired one. |
| `validate` | Runs after compilation with a `PluginCliInfo`; throw to reject the CLI. |
| `runtime` | Runtime hooks built in `setup`, for behavior that depends on the plugin's settings. |

Between plugins, later ones win for `commands`, `messages` and `manpage`. `footer` is appended, `complete` providers are chained in order and `runtime` hooks are composed in order. `globals` never silently override: a duplicate key is an error. Command builders run after every plugin is applied, so at runtime they see plugin-contributed globals too (their types stay erased).

`validate` sees the compiled tree, not the raw declaration:

```ts
const strict: Plugin = {
  name: "strict",
  setup: () => ({
    validate: (cli) => {
      if (!cli.commands.some((entry) => entry.path[0] === "serve")) {
        throw new Error("the serve command is required");
      }
    },
  }),
};
```

A throw is wrapped as `buicl: plugin '<name>': <message>`.

`Cli.plugins` lists the applied plugin names. A validator and a manpage renderer see a `PluginCliInfo`: the CLI's globals, footer, default command and examples, plus every command's path, description, aliases, hidden and deprecation flags, examples and whether it has a `run`.

## Runtime hooks

| Hook | When | Notes |
| --- | --- | --- |
| `beforeParse` | Before `argv` is parsed, including the `__complete` protocol | Return a new `argv`, or nothing to keep it. Chained in plugin order. |
| `afterParse` | After a successful parse, before help/version handling | Normal parse path only (`help <command>` and `__complete` return earlier). May return a replaced `ParsedInvocation`; cannot change the resolved command. `path` is presentation metadata. |
| `beforeRun` | Before the command | Application hook first, then plugins in order. |
| `afterRun` | After the command, also when it throws | Receives a `RunOutcome`: `{ result }` or `{ error }`. Plugins in reverse order, then the application hook. Every hook runs even if one throws; the first failure is rethrown. |
| `onError` | When parsing or running throws | Application hook first, then plugins; the first exit code returned wins. |

`beforeParse` is useful for aliases and for normalising arguments:

```ts
const alias: Plugin = {
  name: "alias",
  runtime: {
    beforeParse: (argv) => (argv[0] === "hi" ? ["greet", ...argv.slice(1)] : undefined),
  },
};
```

`afterParse` can inject defaults or reject an invocation:

```ts
const defaults: Plugin = {
  name: "defaults",
  runtime: {
    afterParse: (invocation) => ({
      ...invocation,
      values: { ...invocation.values, name: invocation.values.name ?? "world" },
    }),
  },
};
```

## Completion and manpage

Completion providers are queried in order and their candidates are concatenated and de-duplicated. A provider that throws is skipped, so the others still contribute.

A manpage contribution receives a `PluginCliInfo` projection of the compiled CLI and replaces the renderer wired in by `@buicl/full`.

## Typing limits

A plugin's `globals` and `commands` are erased at the type level, exactly like a `CommandMap`. The values are present at runtime, but `run` functions only see types from the declaration. Cast when you read a plugin-contributed global, or have the plugin expose typed helpers of its own. `definePlugin` types the settings slice inside `setup`; the plugin it returns is still `Plugin<G>`.

## See also

- [Configuration](/guide/config)
- [Design principles](/guide/design)
