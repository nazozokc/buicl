/**
 * buicl core — a zero-dependency, type-safe CLI toolkit.
 *
 * Declare a command tree once; parsing, validation, help and exit codes all
 * come from that declaration. This is the whole of `@buicl/mini`; `@buicl/full`
 * adds prompts, configuration, completion and manpages on top.
 */

export type {
  BooleanOptions,
  CountOptions,
  CustomOptions,
  NumberOptions,
  OneOfArg,
  OneOfOptions,
  PositionalOptions,
  StringOptions,
} from "./arg.ts";
export { arg } from "./arg.ts";
export { defineCli, main } from "./cli.ts";
export type { DefineOptions } from "./cli.ts";
export { command } from "./command.ts";
export { defaultMessages, jaMessages } from "./messages.ts";
export type { Messages } from "./messages.ts";
export {
  InvalidValueError,
  UnknownCommandError,
  UnknownOptionError,
  UsageError,
} from "./errors.ts";
export { createIO } from "./io.ts";
export { composeCompletion, definePlugin } from "./plugin.ts";
export type {
  ParsedInvocation,
  Plugin,
  PluginCliInfo,
  PluginCommandInfo,
  PluginContribution,
  PluginSetup,
  RuntimeHooks,
} from "./plugin.ts";
export type {
  Arg,
  ArgKind,
  Args,
  ArgValue,
  BooleanArg,
  Cli,
  CliConfig,
  CliInfo,
  Command,
  CommandBuilder,
  CommandDeclaration,
  CommandFactory,
  CommandMap,
  CommandResult,
  CompletionContext,
  CompletionProvider,
  CountArg,
  CustomArg,
  EnvNames,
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
  RunOutcome,
  Shell,
  StringArg,
  Values,
} from "./types.ts";
export { displayWidth, padEnd, stripAnsi, wrapText } from "./width.ts";
export { createPainter, detectColor } from "./style.ts";
export type { Painter } from "./style.ts";
