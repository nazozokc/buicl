# Public API

## Main entry `eazcli`

### Functions

| Export | Summary |
| --- | --- |
| `defineCli(config)` | Validates the declaration and returns a runnable `Cli` |
| `main(cli, argv?)` | Assigns the exit code of `cli.run()` to `process.exitCode` |
| `command(declaration)` | Declares a command |
| `withGlobals(globals)` | Returns a command factory that flows the global options' types into `run` |
| `createIO(overrides?)` | Creates an `IO` with `process` as the default |
| `text` / `confirm` / `select` / `number` / `password` | Interactive prompts ([Prompt](/guide/prompt)) |
| `displayWidth(text)` | Returns the display width in terminal cells after stripping ANSI |
| `padEnd(text, width)` | Pads on the right by cell width (without truncating) |
| `stripAnsi(text)` | Removes ANSI escape sequences |

### `arg`

| Builder | Spec produced |
| --- | --- |
| `arg.string(options?)` | `StringArg` |
| `arg.number(options?)` | `NumberArg` |
| `arg.boolean(options?)` | `BooleanArg` |
| `arg.positional(options?)` | `PositionalArg` |
| `arg.oneOf(choices, options?)` | `StringArg` + `choices` |
| `arg.enum` | Alias of `arg.oneOf` |

### Constants

| Export | Value |
| --- | --- |
| `SUPPORTED_SHELLS` | `["bash", "zsh", "fish"]` |

### Error classes

| Export | Base | Exit code |
| --- | --- | --- |
| `UsageError` | `Error` | 2 |
| `UnknownOptionError` | `UsageError` | 2 |
| `UnknownCommandError` | `UsageError` | 2 |
| `InvalidValueError` | `UsageError` | 2 |
| `PromptCancelledError` | `Error` | 1 (default) |

### Types

`Arg`, `ArgKind`, `ArgValue`, `OptionArg`, `StringArg`, `NumberArg`, `BooleanArg`, `PositionalArg`,
`StringOptions`, `NumberOptions`, `BooleanOptions`, `PositionalOptions`, `OneOfArg`, `OneOfOptions`,
`Values`, `IsPresent`, `Cli`, `CliConfig`, `CliInfo`, `Command`, `CommandDeclaration`, `CommandMap`,
`CommandResult`, `RunContext`, `RunOptions`, `HelpOptions`, `ManpageOptions`, `Hooks`, `IO`, `Shell`,
`PromptOptions`, `TextPromptOptions`, `NumberPromptOptions`, `PasswordPromptOptions`

## Subpaths

### `eazcli/testing`

```ts
import { captureIO } from "eazcli/testing";

const capture = captureIO();
// capture.io / capture.stdout() / capture.stderr() / capture.reset()
```

Types: `CapturedIO`

### `eazcli/config`

```ts
import { ConfigError, configPath, findUp, loadConfig } from "eazcli/config";
```

Types: `LoadConfigOptions<T>`, `ConfigSource<T>`

### `eazcli/prompt`

```ts
import { confirm, number, password, PromptCancelledError, select, text } from "eazcli/prompt";
```

Types: `PromptOptions`, `TextPromptOptions`, `NumberPromptOptions`, `PasswordPromptOptions`

`text` / `confirm` / `select` / `number` / `password` and `PromptCancelledError` are also available from the main entry.
