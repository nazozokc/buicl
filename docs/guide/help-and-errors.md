# Help and errors

## Help

`cli.help(path?, { color?, width? })` is a pure function that returns a string. It depends on neither `process` nor the clock, so you can reuse it for tests, documentation generation, and manpage generation.

```ts
const cli = defineCli({ name: "app", version: "1.0.0", commands: { /* ... */ } });

cli.help();              // ルート
cli.help(["tag", "add"]); // サブコマンド
cli.help([], { color: true }); // ANSI 装飾あり
cli.help([], { width: 60 });    // 60 セルで折り返す
```

Long descriptions wrap to `width` cells (default 80), measured with East Asian width so Japanese and emoji stay aligned. On a terminal, `--help` uses the terminal width instead.

Option rows also carry their `[default: ...]`, `[choices: ...]`, `(required)` and `[--no-...]` negation, and command listings show aliases and deprecation.

These shortcuts are available at runtime:

| Invocation | Output | Exit code |
| --- | --- | --- |
| `--help` / `-h` | Help for the current command (stdout) | 0 |
| `help <command>` | Help for the given command (stdout) | 0 |
| `--version` / `-V` | Version (stdout) | 0 |

`help` is routed only when there is no command named `help` in the command tree. Only the words before the first option form the path, so `help tag --limit 5` shows `tag`'s help. Lines laid out in `footer` appear at the end of the root help.

## Error classes

| Class | Meaning | Exit code |
| --- | --- | --- |
| `UsageError` | Incorrect invocation. You can pass a `hint` | 2 |
| `UnknownOptionError` | A nonexistent option (derived from `UsageError`) | 2 |
| `UnknownCommandError` | A nonexistent command (derived from `UsageError`) | 2 |
| `InvalidValueError` | A value that failed spec validation (derived from `UsageError`) | 2 |
| Any other exception | An app bug or a runtime error | 1 |

Success is 0.

```ts
import { UsageError } from "@buicl/full";

throw new UsageError("--clear を指定してください", {
  hint: "app cache --clear",
});
```

If you omit `UsageError`'s `hint`, ``Run `app help` for usage.`` is printed.

## Error output shape

```console
✗ missing required argument '<name>'
Run `greet help` for usage.
```

If you define an `onError` hook, you can replace this report and the exit code entirely. Returning `undefined` falls back to the default behavior.

```ts
const cli = defineCli({
  name: "app",
  hooks: {
    onError: (error, io) => {
      if (error instanceof UsageError) return undefined; // 既定表示
      io.stderr(`internal error: ${String(error)}\n`);
      return 70;
    },
  },
});
```

## `IO`

The `IO` passed to `run` is the only point of contact with the outside world.

```ts
interface IO {
  stdout(text: string): void;
  stderr(text: string): void;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly isTTY: boolean;
  readonly color: boolean;
  readonly columns?: number;
}
```

`createIO(overrides?)` creates an `IO` with only some parts replaced. The defaults are `process`'s stdout / stderr / env / terminal width, plus automatic color detection based on TTY.

```ts
import { createIO } from "@buicl/full";

const io = createIO({ color: true });
```

Pass it to `cli.run(argv, { io })` to swap the output destination for tests or pipes.

## Localising messages

Every user-facing string the toolkit prints comes from a message catalog. Pass a partial catalog as `messages`; it is merged over English.

```ts
import { defineCli, jaMessages } from "@buicl/full";

const cli = defineCli({
  name: "app",
  messages: jaMessages, // or { commands: "SUBCOMMANDS" } for one string
  commands: { /* ... */ },
});
```

The catalog (`Messages`) covers help section titles, the implicit `help` description, hints, unknown option/command errors, missing values, invalid values, environment errors and deprecation warnings. `defaultMessages` is the English catalog and `jaMessages` the Japanese one.

Definition-time validation errors (a duplicate short flag, a bad default) are aimed at the developer and stay in English.
