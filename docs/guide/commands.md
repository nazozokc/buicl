# Commands

## `defineCli(config)`

Declares the whole CLI and returns a `Cli`.

```ts
interface CliConfig<G extends Args = Args> {
  name: string;
  version?: string;
  description?: string;
  globals?: G; // 全コマンド共通のオプション
  commands?: Record<string, Command> | ((cmd: CommandFactory<G>) => Record<string, Command>);
  hooks?: {
    beforeRun?: (ctx: RunContext<G>) => void | Promise<void>;
    afterRun?: (ctx: RunContext<G>) => void | Promise<void>;
    onError?: (error: unknown, io: IO) => number | undefined | Promise<number | undefined>;
  };
  footer?: readonly string[]; // ルートヘルプの末尾に出す行
}
```

When `commands` is a function, its argument is `command` bound to `globals`: declarations made through it see the global options in `run`'s `values`. See [Global options](/guide/globals).

The returned `Cli` has the following methods.

| Method | Purpose |
| --- | --- |
| `run(argv?, { io? })` | Runs once. Returns the exit code as `Promise<number>` |
| `help(path?, { color? })` | Pure function that returns the help for the given path as a string |
| `completion(shell)` | Completion script for bash / zsh / fish |
| `manpage(options?)` | Returns the whole CLI as a one-page roff document |

## `command(declaration)`

Declares a single command. Put it in `commands` to build the tree.

```ts
interface CommandDeclaration<A> {
  description?: string;
  args?: A;
  aliases?: readonly string[]; // 別名。パスは正規名に解決される
  commands?: Record<string, Command>; // ネストしたサブコマンド
  hidden?: boolean; // ヘルプ一覧に出さない
  examples?: readonly (readonly [string, string])[]; // [実行例, 説明]
  run?: (ctx: RunContext<A>) => void | number | Promise<void | number>;
}
```

If `run` returns a number, it becomes the exit code as-is. Returning nothing means 0.

```ts
const clean = command({
  description: "remove build output",
  run: ({ io }) => {
    io.stdout("removed dist\n");
    return 0;
  },
});
```

## Nesting and aliases

`commands` can be nested to any depth. Adding `aliases` lets you invoke a command by another name, but `RunContext.path` always contains the canonical name.

```ts
const cli = defineCli({
  name: "notes",
  commands: {
    tag: command({
      aliases: ["t"],
      description: "manage tags",
      commands: {
        add: command({
          args: { name: arg.positional() },
          run: ({ values, path }) => {
            // path は ["tag", "add"]（"t add" と呼んでも同じ）
          },
        }),
      },
    }),
  },
});
```

## hidden and examples

- Commands with `hidden: true` disappear from help, completion, and manpage listings, but can still be run
- `examples` are shown in the command's help

```ts
const deploy = command({
  description: "deploy the app",
  hidden: true,
  examples: [["deploy --env prod", "deploy to production"]],
  run: () => {},
});
```

## Hooks

`defineCli({ hooks })` wraps a single run.

| Hook | Timing |
| --- | --- |
| `beforeRun` | After parsing and validation, before `run` |
| `afterRun` | After `run`. **Runs even if the command throws** |
| `onError` | On exceptions. Return a number to replace the default error output and exit code |

```ts
const cli = defineCli({
  name: "app",
  hooks: {
    beforeRun: ({ path }) => console.error(`running ${path.join(" ")}`),
    onError: (error, io) => {
      io.stderr(`custom: ${String(error)}\n`);
      return 1;
    },
  },
});
```

## Root behavior

- If the root or a group has no `run` and is invoked with no arguments, help goes to **stderr** and the exit code is 1
- `--help` / `help <command>` prints help to stdout and exits 0
- `--version` prints the version and exits 0 (an empty line if none is declared)

`footer` lines are appended verbatim to the end of the root help.
