/**
 * Turning a declaration into a compiled tree.
 *
 * Everything that can be checked without running anything is checked here, at
 * `defineCli` time: reserved names, duplicate short flags, contradictory specs,
 * colliding subcommands. A definition mistake fails at import, not on the one
 * invocation that happens to hit it.
 */

import type {
  Args,
  CliConfig,
  Command,
  CommandResult,
  Hooks,
  OptionArg,
  PositionalArg,
  RunContext,
} from "./types.ts";
import { assertNoPositionalGlobals, isRepeated, kebab } from "./util.ts";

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
  /** Options shared by every command. */
  readonly globalArgs: Args;
}

const RESERVED_KEYS: ReadonlySet<string> = new Set(["help", "version"]);
const RESERVED_SHORTS: ReadonlySet<string> = new Set(["h", "V"]);

/** `--help` and `--version`, available at every level. */
const BUILTIN_ARGS: Args = {
  help: { kind: "boolean", short: "h", description: "show help", negatable: false },
  version: { kind: "boolean", short: "V", description: "print the version", negatable: false },
};

const fail = (message: string): never => {
  throw new Error(`eazcli: ${message}`);
};

const isPositionalSpec = (spec: Args[string]): spec is PositionalArg => spec.kind === "positional";

/** Validate one command's own argument table. */
const validateArgs = (args: Args, where: string): void => {
  const shorts = new Map<string, string>();
  const longs = new Set<string>();
  let sawRepeatedPositional = false;

  for (const [key, spec] of Object.entries(args)) {
    if (!/^[A-Za-z][A-Za-z0-9]*$/.test(key)) {
      fail(`${where}: argument name '${key}' must be ASCII camelCase`);
    }
    if (RESERVED_KEYS.has(key)) {
      fail(`${where}: '${key}' is reserved by the toolkit`);
    }

    if (isPositionalSpec(spec)) {
      if (sawRepeatedPositional) {
        fail(`${where}: positional '<${key}>' cannot follow a repeated positional`);
      }
      if (spec.multiple === true) {
        sawRepeatedPositional = true;
        if (spec.default !== undefined) {
          fail(`${where}: repeated positional '<${key}>' cannot have a default`);
        }
      }
      continue;
    }

    if (spec.short !== undefined) {
      if (!/^[A-Za-z0-9]$/.test(spec.short)) {
        fail(`${where}: short option '${spec.short}' must be a single alphanumeric character`);
      }
      if (RESERVED_SHORTS.has(spec.short)) {
        fail(`${where}: short option '-${spec.short}' is reserved by the toolkit`);
      }
      const taken = shorts.get(spec.short);
      if (taken !== undefined) {
        fail(`${where}: short option '-${spec.short}' is used by '${taken}' and '${key}'`);
      }
      shorts.set(spec.short, key);
    }

    const long = kebab(key);
    if (longs.has(long)) {
      fail(`${where}: '${key}' collides with another option spelled '--${long}'`);
    }
    longs.add(long);

    if (spec.required === true && spec.default !== undefined) {
      fail(`${where}: '${key}' cannot be both required and defaulted`);
    }
    if (isRepeated(spec) && spec.default !== undefined) {
      fail(`${where}: repeated option '${key}' cannot have a default`);
    }

    if (spec.kind === "string" && spec.choices !== undefined) {
      if (spec.choices.length === 0) {
        fail(`${where}: '${key}' has an empty choices list`);
      }
      if (spec.default !== undefined && !spec.choices.includes(spec.default)) {
        fail(`${where}: default '${spec.default}' of '${key}' is not one of its choices`);
      }
    }

    if (spec.kind === "number") {
      if (spec.min !== undefined && spec.max !== undefined && spec.min > spec.max) {
        fail(`${where}: '${key}' has min ${spec.min} above max ${spec.max}`);
      }
      if (spec.default !== undefined) {
        if (spec.min !== undefined && spec.default < spec.min) {
          fail(`${where}: default ${spec.default} of '${key}' is below min ${spec.min}`);
        }
        if (spec.max !== undefined && spec.default > spec.max) {
          fail(`${where}: default ${spec.default} of '${key}' is above max ${spec.max}`);
        }
      }
    }
  }

  // `--no-foo` must not be reachable through two different declarations.
  for (const [key, spec] of Object.entries(args)) {
    if (spec.kind !== "boolean" || spec.negatable === false) continue;
    const negated = `no-${kebab(key)}`;
    if (longs.has(negated)) {
      fail(`${where}: '${key}' implies '--${negated}', which is already taken`);
    }
  }
};

/** Validate the CLI-wide option table. Positionals have no meaning there. */
const validateGlobalArgs = (args: Args): void => {
  assertNoPositionalGlobals(args);
  validateArgs(args, "global options");
};

/**
 * Check that a command's own options do not collide with the global ones.
 *
 * Each table is already internally consistent by the time this runs; this only
 * covers the cross-table cases.
 */
const validateCombined = (globals: Args, own: Args, where: string): void => {
  const tables = [
    { origin: "global", args: globals },
    { origin: "command", args: own },
  ] as const;

  const keys = new Map<string, string>();
  const longs = new Map<string, string>();
  const shorts = new Map<string, string>();

  for (const { origin, args } of tables) {
    for (const [key, spec] of Object.entries(args)) {
      const keyOwner = keys.get(key);
      if (keyOwner !== undefined) {
        fail(`${where}: '${key}' is declared as both a ${keyOwner} option and a ${origin} option`);
      }
      keys.set(key, origin);

      if (isPositionalSpec(spec)) continue;

      const long = kebab(key);
      const longOwner = longs.get(long);
      if (longOwner !== undefined) {
        fail(
          `${where}: '--${long}' is declared as both a ${longOwner} option and a ${origin} option`,
        );
      }
      longs.set(long, origin);

      if (spec.short !== undefined) {
        const shortOwner = shorts.get(spec.short);
        if (shortOwner !== undefined) {
          fail(
            `${where}: short option '-${spec.short}' is used by both a ${shortOwner} option and a ${origin} option`,
          );
        }
        shorts.set(spec.short, origin);
      }
    }
  }

  for (const { args } of tables) {
    for (const [key, spec] of Object.entries(args)) {
      if (spec.kind !== "boolean" || spec.negatable === false) continue;
      const negated = `no-${kebab(key)}`;
      const owner = longs.get(negated);
      if (owner !== undefined) {
        fail(`${where}: '${key}' implies '--${negated}', which collides with a ${owner} option`);
      }
    }
  }
};

const validateCommandName = (name: string, where: string): void => {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) {
    fail(`${where}: command name '${name}' must be lower kebab-case`);
  }
};

/** Build one level, then recurse into its subcommands. */
const compileNode = (
  key: string,
  names: readonly string[],
  command: Command,
  globals: Args,
): CompiledNode => {
  const where = names.length > 1 ? `command '${names[0]}'` : `command '${key}'`;
  const ownArgs = command.args ?? {};
  validateArgs(ownArgs, where);
  validateCombined(globals, ownArgs, where);

  const args: Args = { ...BUILTIN_ARGS, ...ownArgs, ...globals };
  const longs = new Map<string, OptionEntry>();
  const shorts = new Map<string, OptionEntry>();
  const positionals: PositionalEntry[] = [];

  for (const [argKey, spec] of Object.entries(args)) {
    if (isPositionalSpec(spec)) {
      positionals.push({ key: argKey, spec });
      continue;
    }
    const entry: OptionEntry = { key: argKey, spec };
    longs.set(kebab(argKey), entry);
    if (spec.short !== undefined) shorts.set(spec.short, entry);
  }

  const children = new Map<string, CompiledNode>();
  const childList: CompiledNode[] = [];

  for (const [childKey, childCommand] of Object.entries(command.commands ?? {})) {
    validateCommandName(childKey, where);
    for (const alias of childCommand.aliases ?? []) {
      validateCommandName(alias, where);
      if (alias === childKey) {
        fail(`${where}: alias '${alias}' repeats the name of '${childKey}'`);
      }
    }

    const child = compileNode(
      childKey,
      [childKey, ...(childCommand.aliases ?? [])],
      childCommand,
      globals,
    );

    for (const name of child.names) {
      const existing = children.get(name);
      if (existing !== undefined) {
        fail(`${where}: command name '${name}' is used by '${existing.key}' and '${childKey}'`);
      }
      children.set(name, child);
    }

    childList.push(child);
  }

  if (childList.length > 0 && positionals.length > 0) {
    fail(`${where}: a command with subcommands cannot declare positional arguments`);
  }

  return {
    key,
    names,
    description: command.description,
    hidden: command.hidden === true,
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
export const compileCli = <G extends Args>(config: CliConfig<G>): CompiledCli => {
  if (!/^[A-Za-z][A-Za-z0-9._-]*$/.test(config.name)) {
    fail(`CLI name '${config.name}' must start with a letter and contain no whitespace`);
  }

  const globals = (config.args ?? {}) as Args;
  validateGlobalArgs(globals);

  // `config.args` are the CLI-wide options, not the root command's own ones.
  const rootCommand: Command = {
    ...(config.description === undefined ? {} : { description: config.description }),
    ...(config.commands === undefined ? {} : { commands: config.commands }),
  };
  const root = compileNode(config.name, [config.name], rootCommand, globals);

  return {
    ...root,
    name: config.name,
    version: config.version,
    footer: config.footer ?? [],
    // `Hooks<G>` is contravariant; the compiled tree only needs the erased shape.
    hooks: (config.hooks ?? {}) as Hooks,
    globalArgs: globals,
  };
};
