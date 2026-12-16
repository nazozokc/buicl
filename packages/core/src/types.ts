/**
 * The public type surface: argument specifications, command declarations and
 * everything a `run` function receives.
 *
 * A spec is a plain object. The builders in `arg.ts` return these shapes, so a
 * spec written by hand and one written with a builder are interchangeable —
 * serialisability is the point, not an accident.
 */

import type { Messages } from "./messages.ts";
import type { Plugin } from "./plugin.ts";

/** Discriminant of every argument specification. */
export type ArgKind = "string" | "number" | "boolean" | "positional" | "count" | "custom";

/**
 * Environment variable names an option falls back to.
 *
 * A single name or a list tried in order; the first one that is set wins.
 */
export type EnvNames = string | readonly string[];

/** Shared fields of every argument specification. */
interface ArgBase {
  readonly description?: string;
  /** Keep the argument out of help listings; it still parses. */
  readonly hidden?: boolean;
  /** Warn on use. A string is the reason shown with the warning. */
  readonly deprecated?: boolean | string;
}

/** A `--name <value>` option whose value stays a string. */
export interface StringArg extends ArgBase {
  readonly kind: "string";
  readonly short?: string;
  readonly multiple?: boolean;
  readonly required?: boolean;
  readonly default?: string;
  readonly choices?: readonly string[];
  /** Environment variable fallback(s), applied after the CLI and before the default. */
  readonly env?: EnvNames;
  /** Minimum length in characters. */
  readonly min?: number;
  /** Maximum length in characters. */
  readonly max?: number;
  /** Pattern the value must match. */
  readonly pattern?: RegExp;
}

/** A `--name <value>` option coerced to a finite number. */
export interface NumberArg extends ArgBase {
  readonly kind: "number";
  readonly short?: string;
  readonly multiple?: boolean;
  readonly required?: boolean;
  readonly default?: number;
  readonly min?: number;
  readonly max?: number;
  readonly env?: EnvNames;
}

/** A `--name` switch. `negatable` (default `true`) enables `--no-name`. */
export interface BooleanArg extends ArgBase {
  readonly kind: "boolean";
  readonly short?: string;
  readonly required?: boolean;
  readonly default?: boolean;
  readonly negatable?: boolean;
  readonly env?: EnvNames;
}

/** A `--name` flag that counts its occurrences: `-vvv` is `3`. */
export interface CountArg extends ArgBase {
  readonly kind: "count";
  readonly short?: string;
  readonly default?: number;
  readonly env?: EnvNames;
}

/** An option parsed by a caller-supplied function. */
export interface CustomArg<T = unknown> extends ArgBase {
  readonly kind: "custom";
  readonly short?: string;
  readonly multiple?: boolean;
  readonly required?: boolean;
  readonly default?: T;
  /** Placeholder shown in help, e.g. `url`. */
  readonly placeholder?: string;
  readonly env?: EnvNames;
  readonly parse: (raw: string) => T;
}

/** A bare value such as `<file>`; `multiple` turns it into `<file...>`. */
export interface PositionalArg extends ArgBase {
  readonly kind: "positional";
  readonly required?: boolean;
  readonly multiple?: boolean;
  readonly default?: string;
  readonly choices?: readonly string[];
  /** Minimum length in characters. */
  readonly min?: number;
  /** Maximum length in characters. */
  readonly max?: number;
}

/** Any option, i.e. an argument spelled with dashes. */
export type OptionArg = StringArg | NumberArg | BooleanArg | CountArg | CustomArg<unknown>;

/** Any argument specification. */
export type Arg = OptionArg | PositionalArg;

/** A named table of argument specifications. */
export type Args = Record<string, Arg>;

/** The value a custom spec produces, inferred from its `parse`. */
type CustomValue<S> = S extends { readonly parse: (raw: string) => infer T } ? T : string;

/** The value a single specification produces. */
export type ArgValue<S extends Arg> = S extends { readonly kind: "boolean" }
  ? boolean
  : S extends { readonly kind: "count" }
    ? number
    : S extends { readonly kind: "custom" }
      ? WithMany<S, CustomValue<S>>
      : S extends { readonly kind: "number" }
        ? WithMany<S, number>
        : S extends { readonly kind: "string" }
          ? WithMany<S, StringChoice<S>>
          : S extends { readonly kind: "positional" }
            ? WithMany<S, string>
            : never;

type WithMany<S, V> = S extends { readonly multiple: true } ? V[] : V;

/** Literal union of `choices`, or `string` when the spec has none. */
type StringChoice<S> = S extends { readonly choices: readonly (infer C)[] } ? C : string;

/**
 * Whether a value is always present in `values`.
 *
 * Positionals always are (a repeated one is at least `[]`), and so are options
 * carrying a `default` or marked `required`. Everything else is optional.
 */
export type IsPresent<S extends Arg> = S extends { readonly kind: "count" }
  ? true
  : S extends { readonly kind: "positional" }
    ? S extends { readonly multiple: true }
      ? true
      : S extends { readonly default: unknown }
        ? true
        : S extends { readonly required: false }
          ? false
          : true
    : S extends { readonly required: true }
      ? true
      : S extends { readonly default: unknown }
        ? true
        : false;

type Prettify<T> = { [K in keyof T]: T[K] } & {};

/** The `values` object produced from an argument table. */
export type Values<A extends Args> = Prettify<
  { [K in keyof A as IsPresent<A[K]> extends true ? K : never]: ArgValue<A[K]> } & {
    [K in keyof A as IsPresent<A[K]> extends true ? never : K]?: ArgValue<A[K]>;
  }
>;

/** Shells with a generated completion script. */
export type Shell = "bash" | "zsh" | "fish" | "powershell";

/** Everything the toolkit itself needs to talk to the outside world. */
export interface IO {
  /** Write to standard output, newline included by the caller. */
  stdout(text: string): void;
  /** Write to standard error, newline included by the caller. */
  stderr(text: string): void;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly isTTY: boolean;
  readonly color: boolean;
  /** Terminal width in cells, when the output stream knows it. */
  readonly columns?: number;
}

/** Identity of the CLI, handed to every run function. */
export interface CliInfo {
  readonly name: string;
  readonly version?: string;
  readonly description?: string;
}

/** What a command's `run` function receives. */
export interface RunContext<A extends Args = Args> {
  /** Parsed and validated values, keyed by the spec names. */
  readonly values: Values<A>;
  /** Positional tokens the declared arguments did not claim. */
  readonly positionals: readonly string[];
  /** Tokens after `--`, untouched. */
  readonly rest: readonly string[];
  /** Unknown option tokens accepted by a `passthrough` command, in order. */
  readonly passthrough: readonly string[];
  /** Resolved command path, e.g. `["tag", "rename"]`; empty for the root. */
  readonly path: readonly string[];
  readonly io: IO;
  readonly cli: CliInfo;
  /**
   * Render a completion script for this CLI. Pure; safe to call at runtime.
   *
   * Present only when the completion renderer was wired in (it is in
   * `@buicl/full`, absent from `@buicl/mini`).
   */
  readonly completion?: (shell: Shell) => string;
  /**
   * Render this CLI's manpage. Pure; safe to call at runtime.
   *
   * Present only when the manpage renderer was wired in (it is in
   * `@buicl/full`, absent from `@buicl/mini`).
   */
  readonly manpage?: (options?: ManpageOptions) => string;
}

/** What a dynamic completion provider receives. */
export interface CompletionContext {
  /** Words typed after the program name, including the current partial word. */
  readonly words: readonly string[];
  /** The word being completed, i.e. the last of `words`. */
  readonly current: string;
  /** Best-effort resolved command path. */
  readonly path: readonly string[];
}

/** Returns completion candidates for one position. */
export type CompletionProvider = (
  context: CompletionContext,
) => readonly string[] | Promise<readonly string[]>;

/** What a `run` function may return; a number becomes the exit code. */
// A command that returns nothing is allowed.
export type CommandResult = void | number | Promise<void | number>;

/**
 * A registered command, with its argument types erased.
 *
 * Registration cannot keep `A` without making the command map unusable, so the
 * erased shape is what the tree stores. `CommandDeclaration` is the typed form
 * `command()` accepts; the cast lives there and nowhere else.
 */
export interface Command {
  readonly description?: string;
  readonly args?: Args;
  /** Extra names that resolve to this command. */
  readonly aliases?: readonly string[];
  readonly commands?: CommandMap | CommandBuilder;
  /** Keep the command out of the help listing. */
  readonly hidden?: boolean;
  /** Warn when this command is used. A string is the reason shown. */
  readonly deprecated?: boolean | string;
  /**
   * Accept unknown options instead of failing.
   *
   * Unknown long and short options are collected verbatim on
   * `RunContext.passthrough`. A standalone `--foo` does not consume the next
   * token; only `--foo=bar` keeps a value attached.
   */
  readonly passthrough?: boolean;
  /** Examples shown in the command help, as `[invocation, description]`. */
  readonly examples?: readonly (readonly [string, string])[];
  readonly run?: (ctx: RunContext) => CommandResult;
}

/**
 * A command declaration with typed arguments, as accepted by `command()`.
 *
 * `V` is the full argument table the run function sees. It is `A` for a plain
 * command and `G & A` when the command was built by a `CommandFactory`.
 */
export interface CommandDeclaration<A extends Args = Args, V extends Args = A>
  extends Omit<Command, "args" | "run" | "commands"> {
  readonly args?: A;
  /** Nested commands, or a builder that receives the parent's arguments. */
  readonly commands?: CommandMap | CommandBuilder<V>;
  readonly run?: (ctx: RunContext<V>) => CommandResult;
}

/** A name-to-command table. */
export type CommandMap = Readonly<Record<string, Command>>;

/** Builds a child command table with the parent's arguments in scope. */
export type CommandBuilder<G extends Args = Args> = (cmd: CommandFactory<G>) => CommandMap;

/**
 * A command factory bound to a CLI's global options.
 *
 * The declaration it accepts is typed as `G & A`, so a `run` function sees the
 * globals without the caller repeating the global table.
 */
export type CommandFactory<G extends Args = Record<never, never>> = <
  const A extends Args = Record<never, never>,
>(
  declaration: CommandDeclaration<A, G & A>,
) => Command;

/**
 * What a finished command left behind, handed to `afterRun`.
 *
 * Exactly one field is set: `result` when the command returned, `error` when it
 * threw. The command's own failure is still rethrown after the hooks run.
 */
export interface RunOutcome {
  /** The command's return value, when it returned. */
  readonly result?: unknown;
  /** The value the command threw, when it threw. */
  readonly error?: unknown;
}

/** Lifecycle hooks around a single invocation. */
export interface Hooks<G extends Args = Args> {
  readonly beforeRun?: (ctx: RunContext<G>) => void | Promise<void>;
  /**
   * Runs after the command, including when the command throws.
   *
   * `outcome` says how the command ended; hooks that only clean up can ignore
   * it.
   */
  readonly afterRun?: (ctx: RunContext<G>, outcome: RunOutcome) => void | Promise<void>;
  /** Return an exit code to replace the default error report. */
  readonly onError?: (error: unknown, io: IO) => number | undefined | Promise<number | undefined>;
}

/** The declaration handed to `defineCli`. */
export interface CliConfig<G extends Args = Args> {
  readonly name: string;
  readonly version?: string;
  readonly description?: string;
  /** Examples shown in the root help and manpage, as `[invocation, description]`. */
  readonly examples?: readonly (readonly [string, string])[];
  /**
   * Options accepted by every command, including the root.
   *
   * Only options are allowed; a positional would have no meaningful place in
   * every command. Collisions with a command's own arguments fail at
   * definition time. Passing `commands` as a function types them into every
   * `run`.
   */
  readonly globals?: G;
  /**
   * The command tree, or a builder that receives the globals-bound command
   * factory.
   */
  readonly commands?: CommandMap | ((cmd: CommandFactory<G>) => CommandMap);
  /**
   * Declarations applied before compilation.
   *
   * Each plugin can add commands and global options, override messages and
   * footer lines, chain completion providers, contribute a manpage renderer
   * and hook into the run lifecycle. Nothing is loaded dynamically.
   */
  readonly plugins?: readonly Plugin<G>[];
  readonly hooks?: Hooks<G>;
  /**
   * Run when no subcommand is named.
   *
   * The root has no positionals of its own, so this sees the global values
   * only. Cannot be combined with `defaultCommand`.
   */
  readonly run?: (ctx: RunContext<G>) => CommandResult;
  /**
   * Command to dispatch to when none is named.
   *
   * `app --flag value` becomes `app <defaultCommand> --flag value`; a bare
   * `app` runs it too. Cannot be combined with `run`.
   */
  readonly defaultCommand?: string;
  /**
   * Dynamic completion provider.
   *
   * The generated shell scripts reach it through the hidden `__complete`
   * command; `@buicl/full` wires the scripts.
   */
  readonly complete?: CompletionProvider;
  /** Extra lines printed at the bottom of the root help. */
  readonly footer?: readonly string[];
  /** Overrides for the user-facing message catalog; merged over English. */
  readonly messages?: Partial<Messages>;
}

/** A defined CLI. */
export interface Cli {
  readonly name: string;
  readonly version?: string;
  readonly description?: string;
  /**
   * Names of the plugins applied to the declaration, in application order.
   *
   * Empty when none were declared. Useful for tests and for diagnostics that
   * want to know which extensions shaped this CLI.
   */
  readonly plugins: readonly string[];
  /** Run one invocation and resolve to its exit code. Never calls `process.exit`. */
  run(argv?: readonly string[], options?: RunOptions): Promise<number>;
  /** Render help for a command path as a plain string. */
  help(path?: readonly string[], options?: HelpOptions): string;
  /** Render a completion script for the given shell, when wired in. */
  completion?(shell: Shell): string;
  /** Render one roff manpage covering the whole command tree, when wired in. */
  manpage?(options?: ManpageOptions): string;
}

/** Options for `Cli.manpage`. */
export interface ManpageOptions {
  /** Manual section, e.g. `1`. Defaults to `1`. */
  readonly section?: number;
  /** Date shown in the header. Defaults to empty, keeping output deterministic. */
  readonly date?: string;
  /** Source shown in the header. Defaults to `name version`. */
  readonly source?: string;
  /** Manual name shown in the header. Defaults to the CLI name. */
  readonly manual?: string;
  /** Include commands marked `hidden`. Defaults to `false`. */
  readonly includeHidden?: boolean;
  /** Entries for the FILES section, as `[path, description]`. */
  readonly files?: readonly (readonly [string, string])[];
}

/** Options for `Cli.run`. */
export interface RunOptions {
  readonly io?: Partial<IO>;
}

/** Options for `Cli.help`. */
export interface HelpOptions {
  /** Force ANSI styling on or off; defaults to off. */
  readonly color?: boolean;
  /** Wrap width in cells. Defaults to 80. */
  readonly width?: number;
}
