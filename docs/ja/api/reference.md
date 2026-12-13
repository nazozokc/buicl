# 公開 API

## メインエントリ `@buicl/full`

### 関数

| エクスポート | 概要 |
| --- | --- |
| `defineCli(config)` | 宣言を検証し、実行可能な `Cli` を返す |
| `main(cli, argv?)` | `cli.run()` の終了コードを `process.exitCode` に代入する |
| `command(declaration)` | コマンドを宣言する |
| `createIO(overrides?)` | `process` を既定値にした `IO` を作る |
| `text` / `confirm` / `select` / `checkbox` / `number` / `password` / `autocomplete` / `multiline` / `date` | 対話プロンプト（[プロンプト](/ja/guide/prompt)） |
| `displayWidth(text)` | ANSI 除去後の表示幅を端末セル数で返す |
| `padEnd(text, width)` | セル幅基準で右詰めする（切り詰めない） |
| `wrapText(text, width)` | セル幅で折り返す（grapheme を壊さない） |
| `stripAnsi(text)` | ANSI エスケープシーケンスを除去する |

### `arg`

| ビルダー | 生成する spec |
| --- | --- |
| `arg.string(options?)` | `StringArg` |
| `arg.number(options?)` | `NumberArg` |
| `arg.boolean(options?)` | `BooleanArg` |
| `arg.count(options?)` | `CountArg` |
| `arg.custom(options)` | `CustomArg<T>` (`parse` decides `T`) |
| `arg.positional(options?)` | `PositionalArg` |
| `arg.oneOf(choices, options?)` | `StringArg` + `choices` |
| `arg.enum` | `arg.oneOf` の別名 |

### 定数

| エクスポート | 値 |
| --- | --- |
| `SUPPORTED_SHELLS` | `["bash", "zsh", "fish", "powershell"]` |

### エラークラス

| エクスポート | 基底 | 終了コード |
| --- | --- | --- |
| `UsageError` | `Error` | 2 |
| `UnknownOptionError` | `UsageError` | 2 |
| `UnknownCommandError` | `UsageError` | 2 |
| `InvalidValueError` | `UsageError` | 2 |
| `PromptCancelledError` | `Error` | 1（既定） |

### 型

`Arg`、`ArgKind`、`ArgValue`、`OptionArg`、`StringArg`、`NumberArg`、`BooleanArg`、`PositionalArg`、
`StringOptions`、`NumberOptions`、`BooleanOptions`、`PositionalOptions`、`OneOfArg`、`OneOfOptions`、
`Values`、`IsPresent`、`Cli`、`CliConfig`、`CliInfo`、`Command`、`CommandDeclaration`、`CommandMap`、
`CommandResult`、`CompletionContext`、`CompletionProvider`、`RunContext`、`RunOptions`、`HelpOptions`、
`ManpageOptions`、`Hooks`、`IO`、`Shell`、`PromptOptions`、`TextPromptOptions`、`CheckboxOptions`、
`NumberPromptOptions`、`PasswordPromptOptions`

## サブパス

### `@buicl/full/testing`

```ts
import { captureIO } from "@buicl/full/testing";

const capture = captureIO();
// capture.io / capture.stdout() / capture.stderr() / capture.reset()
```

型: `CapturedIO`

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

型: `LoadConfigOptions<T>`、`ConfigSource<T>`

### `@buicl/full/prompt`

```ts
import {
  autocomplete,
  checkbox,
  confirm,
  date,
  multiline,
  number,
  password,
  PromptCancelledError,
  select,
  text,
} from "@buicl/full/prompt";
```

型: `PromptOptions`、`TextPromptOptions`、`CheckboxOptions`、`NumberPromptOptions`、`PasswordPromptOptions`

`text` / `confirm` / `select` / `checkbox` / `number` / `password` と `PromptCancelledError` はメインエントリからも取得できます。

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
