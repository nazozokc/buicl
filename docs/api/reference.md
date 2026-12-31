# Public API

## Main entry `@buicl/full`

### Functions

| Export | Summary |
| --- | --- |
| `defineCli(config, options?)` | Validates the declaration and returns a runnable `Cli` |
| `main(cli, argv?)` | Assigns the exit code of `cli.run()` to `process.exitCode` |
| `command(declaration)` | Declares a command |
| `createIO(overrides?)` | Creates an `IO` with `process` as the default |
| `text` / `confirm` / `select` / `checkbox` / `number` / `password` / `autocomplete` / `search` / `multiline` / `editor` / `date` | Interactive prompts ([Prompt](/guide/prompt)) |
| `displayWidth(text)` | Returns the display width in terminal cells after stripping ANSI |
| `padEnd(text, width)` | Pads on the right by cell width (without truncating) |
| `wrapText(text, width)` | Wraps text to a cell width, preserving graphemes |
| `stripAnsi(text)` | Removes ANSI escape sequences |
| `composeCompletion(providers)` | Chains completion providers, de-duplicating candidates |

### `arg`

| Builder | Spec produced |
| --- | --- |
| `arg.string(options?)` | `StringArg` |
| `arg.number(options?)` | `NumberArg` |
| `arg.boolean(options?)` | `BooleanArg` |
| `arg.count(options?)` | `CountArg` |
| `arg.custom(options)` | `CustomArg<T>` (`parse` decides `T`) |
| `arg.positional(options?)` | `PositionalArg` |
| `arg.oneOf(choices, options?)` | `StringArg` + `choices` |
| `arg.enum` | Alias of `arg.oneOf` |

### Constants

| Export | Value |
| --- | --- |
| `SUPPORTED_SHELLS` | `["bash", "zsh", "fish", "powershell"]` |

### Error classes

| Export | Base | Exit code |
| --- | --- | --- |
| `UsageError` | `Error` | 2 |
| `UnknownOptionError` | `UsageError` | 2 |
| `UnknownCommandError` | `UsageError` | 2 |
| `InvalidValueError` | `UsageError` | 2 |
| `PromptCancelledError` | `Error` | 1 (default) |

### Types

`Arg`, `ArgKind`, `Args`, `ArgValue`, `OptionArg`, `StringArg`, `NumberArg`, `BooleanArg`, `CountArg`, `CustomArg`, `EnvNames`, `PositionalArg`, `CommandBuilder`, `CommandFactory`, `Messages`,
`StringOptions`, `NumberOptions`, `BooleanOptions`, `CountOptions`, `CustomOptions`, `PositionalOptions`, `OneOfArg`, `OneOfOptions`,
`Values`, `IsPresent`, `Cli`, `CliConfig`, `CliInfo`, `Command`, `CommandDeclaration`, `CommandMap`,
`CommandResult`, `CompletionContext`, `CompletionProvider`, `RunContext`, `RunOptions`, `HelpOptions`, `Painter`,
`ManpageOptions`, `Hooks`, `IO`, `Shell`, `DefineOptions`, `ParsedInvocation`, `Plugin`, `PluginCliInfo`, `PluginCommandInfo`, `PluginContribution`, `PluginSetup`, `RuntimeHooks`, `PromptOptions`, `TextPromptOptions`, `CheckboxOptions`, `SelectOptions`,
`NumberPromptOptions`, `PasswordPromptOptions`, `AutocompleteOptions`, `SearchOptions`, `MultilineOptions`, `EditorOptions`, `DatePromptOptions`

## Subpaths

### `@buicl/full/testing`

```ts
import { captureIO } from "@buicl/full/testing";

const capture = captureIO();
// capture.io / capture.stdout() / capture.stderr() / capture.reset()
```

Types: `CapturedIO`, `RunResult`, `RunCommandOptions`

```ts
import { helpSnapshot, runCommand } from "@buicl/full/testing";
```

### `@buicl/full/config`

```ts
import {
  applyEnvOverrides,
  ConfigError,
  configExists,
  configPath,
  findUp,
  loadConfig,
  resolveConfigPath,
  saveConfig,
} from "@buicl/full/config";
```

Types: `LoadConfigOptions<T>`, `ConfigSource<T>`, `ConfigLocation`, `SaveConfigOptions<T>`

### `@buicl/full/prompt`

```ts
import {
  autocomplete,
  checkbox,
  confirm,
  date,
  editor,
  multiline,
  number,
  password,
  PromptCancelledError,
  search,
  select,
  text,
} from "@buicl/full/prompt";
```

Types: `PromptOptions`, `TextPromptOptions`, `CheckboxOptions`, `SelectOptions`, `NumberPromptOptions`, `PasswordPromptOptions`, `AutocompleteOptions`, `SearchOptions`, `MultilineOptions`, `EditorOptions`, `DatePromptOptions`

`text` / `confirm` / `select` / `checkbox` / `number` / `password` / `autocomplete` / `search` / `multiline` / `editor` / `date` and `PromptCancelledError` are also available from the main entry.

### `@buicl/full/chat`

```ts
import {
  chat,
  composerKey,
  createChatState,
  createCommands,
  helpText,
  matchCommands,
  resolveSlash,
  renderComposer,
  renderInline,
  renderItem,
  renderMarkdown,
  renderTranscript,
  renderWelcome,
  tailLines,
  truncate,
  defaultTheme,
  resolveTheme,
} from "@buicl/full/chat";
```

Types: `ChatOptions`, `ChatResult`, `ChatHandler`, `ChatController`, `ChatItem`, `ChatState`, `ChatTheme`, `SlashCommand`, `SlashOutcome`, `ToolStart`, `ToolEnd`, `ComposerEvent`, `ComposerRenderOptions`, `MarkdownOptions`, `RenderOptions`, `ChatAction`, `AssistantStatus`, `ChatExitReason`, `SlashResolution`, `SystemTone`

`chat` runs the interactive conversation loop; the reducer, renderers,
composer key mapping and built-in slash commands are exported for custom
surfaces and tests.

### `@buicl/full/render`

```ts
import { columns, createPainter, logger, spinner, table } from "@buicl/full/render";
```

Types: `TableOptions`, `ColumnsOptions`, `LoggerOptions`, `Logger`, `SpinnerOptions`, `Spinner`, `LogLevel`, `Align`, `Painter`

### `@buicl/full/completion` / `@buicl/full/manpage`

```ts
import { renderCompletion, SUPPORTED_SHELLS } from "@buicl/full/completion";
import { renderManpage } from "@buicl/full/manpage";
```

### Messages

```ts
import { defaultMessages, jaMessages } from "@buicl/full";
```

Type: `Messages`
