/**
 * Definition-time validation.
 *
 * A definition mistake — reserved names, duplicate short flags, contradictory
 * specs, colliding subcommands — should fail at `defineCli` time, not on the one
 * invocation that happens to hit it. Nothing here assembles a tree; it only
 * rejects declarations.
 */

import type { Args, Command, PositionalArg } from "./types.ts";
import { assertNoPositionalGlobals, isRepeated, kebab } from "./util.ts";

const RESERVED_KEYS: ReadonlySet<string> = new Set(["help", "version"]);
const RESERVED_SHORTS: ReadonlySet<string> = new Set(["h", "V"]);

const fail = (message: string): never => {
  throw new Error(`eazcli: ${message}`);
};

/** True when a spec is a positional one. */
export const isPositionalSpec = (spec: Args[string]): spec is PositionalArg =>
  spec.kind === "positional";

/** Validate one command's own argument table. */
export const validateArgs = (args: Args, where: string): void => {
  const shorts = new Map<string, string>();
  const longs = new Set<string>();
  let sawRepeatedPositional = false;

  for (const [key, spec] of Object.entries(args)) {
    if (!/^[a-z][A-Za-z0-9]*$/.test(key)) {
      fail(`${where}: argument name '${key}' must be ASCII camelCase`);
    }
    if (RESERVED_KEYS.has(key)) {
      fail(`${where}: '${key}' is reserved by the toolkit`);
    }
    if (spec.required === true && spec.default !== undefined) {
      fail(`${where}: '${key}' cannot be both required and defaulted`);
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
export const validateGlobalArgs = (args: Args): void => {
  assertNoPositionalGlobals(args);
  validateArgs(args, "global options");
};

/**
 * Check that a command's own options do not collide with the global ones.
 *
 * Each table is already internally consistent by the time this runs; this only
 * covers the cross-table cases.
 */
export const validateCombined = (globals: Args, own: Args, where: string): void => {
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

export const validateCommandName = (name: string, where: string): void => {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) {
    fail(`${where}: command name '${name}' must be lower kebab-case`);
  }
};

export const validateCliName = (name: string): void => {
  if (!/^[A-Za-z][A-Za-z0-9._-]*$/.test(name)) {
    fail(`CLI name '${name}' must start with a letter and contain no whitespace`);
  }
};

/** Check one child's own name and aliases, before any sibling is considered. */
export const validateChildDeclaration = (key: string, child: Command, where: string): void => {
  validateCommandName(key, where);
  const seen = new Set<string>();
  for (const alias of child.aliases ?? []) {
    validateCommandName(alias, where);
    if (alias === key) {
      fail(`${where}: alias '${alias}' repeats the name of '${key}'`);
    }
    if (seen.has(alias)) {
      fail(`${where}: alias '${alias}' is listed more than once for '${key}'`);
    }
    seen.add(alias);
  }
};

/** Reject a child whose canonical name or alias is already taken by a sibling. */
export const assertChildNameAvailable = (
  siblings: ReadonlyMap<string, { readonly key: string }>,
  names: readonly string[],
  where: string,
): void => {
  for (const name of names) {
    const existing = siblings.get(name);
    if (existing !== undefined) {
      fail(`${where}: command name '${name}' is used by '${existing.key}' and '${names[0]}'`);
    }
  }
};

/** A command cannot both dispatch to subcommands and own positional arguments. */
export const validatePositionalScope = (
  childCount: number,
  positionalCount: number,
  where: string,
): void => {
  if (childCount > 0 && positionalCount > 0) {
    fail(`${where}: a command with subcommands cannot declare positional arguments`);
  }
};
