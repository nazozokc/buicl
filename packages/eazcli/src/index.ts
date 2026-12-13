/**
 * eazcli — a zero-dependency, type-safe CLI toolkit.
 *
 * Declare a command tree once; parsing, validation, help and exit codes all
 * come from that declaration.
 */

export type {
  BooleanOptions,
  NumberOptions,
  OneOfArg,
  OneOfOptions,
  PositionalOptions,
  StringOptions,
} from "./arg.ts";
export { arg } from "./arg.ts";
export { defineCli, main } from "./cli.ts";
export { command, withGlobals } from "./command.ts";
export { SUPPORTED_SHELLS } from "./completion.ts";
export {
  InvalidValueError,
  UnknownCommandError,
  UnknownOptionError,
  UsageError,
} from "./errors.ts";
export { createIO } from "./io.ts";
export type {
  NumberPromptOptions,
  PasswordPromptOptions,
  PromptOptions,
  TextPromptOptions,
} from "./prompt.ts";
export {
  confirm,
  number,
  PromptCancelledError,
  password,
  select,
  text,
} from "./prompt.ts";
export type {
  Arg,
  ArgKind,
  ArgValue,
  BooleanArg,
  Cli,
  CliConfig,
  CliInfo,
  Command,
  CommandDeclaration,
  CommandMap,
  CommandResult,
  HelpOptions,
  Hooks,
  IO,
  IsPresent,
  ManpageOptions,
  NumberArg,
  OptionArg,
  PositionalArg,
  RunContext,
  RunOptions,
  Shell,
  StringArg,
  Values,
} from "./types.ts";
export { displayWidth, padEnd, stripAnsi } from "./width.ts";
