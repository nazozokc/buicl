/**
 * Turning a declaration into a compiled tree.
 *
 * Validation lives in `validate.ts`; this module only indexes what survived it.
 * The result is the shape the parser, help renderer and completion generator
 * read, with every lookup they need precomputed.
 */

import type {
  Args,
  CliConfig,
  Command,
  CommandMap,
  CommandResult,
  CompletionProvider,
  Hooks,
  OptionArg,
  PositionalArg,
  RunContext,
} from "./types.ts";
import { kebab } from "./util.ts";
import {
  assertChildNameAvailable,
  isPositionalSpec,
  validateArgs,
  validateChildDeclaration,
  validateCliName,
  validateCombined,
  validateGlobalArgs,
  validatePositionalScope,
} from "./validate.ts";

/** A long or short option entry: the spec key plus the spec itself. */
export interface OptionEntry {
  readonly key: string;
  readonly spec: OptionArg;
}

/** A positional entry, in declaration order. */
export interface PositionalEntry {
  readonly key: string;
  readonly spec: PositionalArg;
}

/** One level of the command tree, fully indexed for parsing and help. */
export interface CompiledNode {
  readonly key: string;
  /** Canonical name first, then aliases. */
  readonly names: readonly string[];
  readonly description: string | undefined;
  readonly hidden: boolean;
  readonly passthrough: boolean;
  /** Arguments declared by this command alone; globals and builtins excluded. */
  readonly ownArgs: Args;
  /** Every argument in scope: builtins, the command's own and the globals. */
  readonly args: Args;
  readonly longs: ReadonlyMap<string, OptionEntry>;
  readonly shorts: ReadonlyMap<string, OptionEntry>;
  readonly positionals: readonly PositionalEntry[];
  readonly children: ReadonlyMap<string, CompiledNode>;
  /** Children in declaration order, each once. */
  readonly childList: readonly CompiledNode[];
  readonly examples: readonly (readonly [string, string])[];
  readonly run: ((ctx: RunContext) => CommandResult) | undefined;
}

/** The compiled root, with the CLI-wide settings. */
export interface CompiledCli extends CompiledNode {
  /** The program name, also the root's key. */
  readonly name: string;
  readonly version: string | undefined;
  readonly footer: readonly string[];
  readonly hooks: Hooks;
  readonly complete: CompletionProvider | undefined;
  /** Options shared by every command. */
  readonly globalArgs: Args;
}

/** A declaration whose command builder has already been resolved. */
export interface CompiledConfig<G extends Args = Args> extends Omit<CliConfig<G>, "commands"> {
  readonly commands?: CommandMap;
}

/**
 * `--help` at every level, and `--version` only when the CLI declares one.
 *
 * A versionless CLI must not advertise `--version` in help, manpage or
 * completion, nor accept it as if it printed something meaningful.
 */
const builtinArgs = (hasVersion: boolean): Args => ({
  help: { kind: "boolean", short: "h", description: "show help", negatable: false },
  ...(hasVersion
    ? {
        version: {
          kind: "boolean" as const,
          short: "V",
          description: "print the version",
          negatable: false as const,
        },
      }
    : {}),
});

interface IndexedArgs {
  readonly longs: Map<string, OptionEntry>;
  readonly shorts: Map<string, OptionEntry>;
  readonly positionals: PositionalEntry[];
}

/** Split an in-scope argument table into long, short and positional lookups. */
const indexArgs = (args: Args): IndexedArgs => {
  const longs = new Map<string, OptionEntry>();
  const shorts = new Map<string, OptionEntry>();
  const positionals: PositionalEntry[] = [];

  for (const [key, spec] of Object.entries(args)) {
    if (isPositionalSpec(spec)) {
      positionals.push({ key, spec });
      continue;
    }
    const entry: OptionEntry = { key, spec };
    longs.set(kebab(key), entry);
    if (spec.short !== undefined) shorts.set(spec.short, entry);
  }

  return { longs, shorts, positionals };
};

/** Canonical name followed by aliases, as the tree indexes them. */
const commandNames = (key: string, command: Command): readonly string[] => [
  key,
  ...(command.aliases ?? []),
];

/** Build one level, then recurse into its subcommands. */
const compileNode = (
  key: string,
  names: readonly string[],
  command: Command,
  globals: Args,
  builtins: Args,
): CompiledNode => {
  const where = names.length > 1 ? `command '${names[0]}'` : `command '${key}'`;
  const ownArgs = command.args ?? {};
  validateArgs(ownArgs, where);
  validateCombined(globals, ownArgs, where);

  const args: Args = { ...builtins, ...ownArgs, ...globals };
  const { longs, shorts, positionals } = indexArgs(args);

  const children = new Map<string, CompiledNode>();
  const childList: CompiledNode[] = [];

  for (const [childKey, childCommand] of Object.entries(command.commands ?? {})) {
    validateChildDeclaration(childKey, childCommand, where);
    const child = compileNode(
      childKey,
      commandNames(childKey, childCommand),
      childCommand,
      globals,
      builtins,
    );
    assertChildNameAvailable(children, child.names, where);
    for (const name of child.names) children.set(name, child);
    childList.push(child);
  }

  validatePositionalScope(childList.length, positionals.length, where);

  return {
    key,
    names,
    description: command.description,
    hidden: command.hidden === true,
    passthrough: command.passthrough === true,
    ownArgs,
    args,
    longs,
    shorts,
    positionals,
    children,
    childList,
    examples: command.examples ?? [],
    run: command.run,
  };
};

/**
 * Compile a CLI declaration, validating it on the way.
 *
 * @param config - The declaration handed to `defineCli`.
 */
export const compileCli = <G extends Args>(config: CompiledConfig<G>): CompiledCli => {
  validateCliName(config.name);

  const globals = (config.globals ?? {}) as Args;
  validateGlobalArgs(globals);

  // `config.args` are the CLI-wide options, not the root command's own ones.
  const rootCommand: Command = {
    ...(config.description === undefined ? {} : { description: config.description }),
    ...(config.commands === undefined ? {} : { commands: config.commands }),
  };
  const root = compileNode(
    config.name,
    [config.name],
    rootCommand,
    globals,
    builtinArgs(config.version !== undefined),
  );

  return {
    ...root,
    name: config.name,
    version: config.version,
    footer: config.footer ?? [],
    // `Hooks<G>` is contravariant; the compiled tree only needs the erased shape.
    hooks: (config.hooks ?? {}) as Hooks,
    complete: config.complete,
    globalArgs: globals,
  };
};
