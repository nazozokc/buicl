/**
 * Binding resolved values to the declared arguments.
 *
 * By the time this runs every typed value exists; binding applies defaults,
 * enforces required options and distributes positional tokens across declared
 * positional arguments. `--help` and `--version` skip the checks: asking for the
 * manual is not an invocation to validate.
 */

import type { CompiledNode } from "../compile.ts";
import { UsageError } from "../errors.ts";
import { kebab } from "../util.ts";

/** How many values a positional needs at minimum. */
const minimumCount = (spec: CompiledNode["positionals"][number]["spec"]): number => {
  if (spec.multiple === true) return spec.required === true ? 1 : 0;
  if (spec.required === false) return 0;
  if (spec.default !== undefined) return 0;
  return 1;
};

/** The final value table plus the positional tokens left unclaimed. */
export interface BoundArguments {
  readonly values: Record<string, unknown>;
  /** Positional tokens no declared argument claimed. */
  readonly positionals: readonly string[];
}

export interface BindOptions {
  /** Skip defaults, required checks and positional assignment. */
  readonly skipValidation?: boolean;
}

/**
 * Apply defaults and positional assignment to already-resolved values.
 *
 * @param node - The node the invocation ended on.
 * @param resolved - Coerced option values, still holding the builtins.
 * @param positionals - Positional tokens collected by the walk.
 * @param options - Whether the invocation needs validating at all.
 */
export const bindArguments = (
  node: CompiledNode,
  resolved: Readonly<Record<string, unknown>>,
  positionals: readonly string[],
  options: BindOptions = {},
): BoundArguments => {
  const values: Record<string, unknown> = { ...resolved };
  delete values.help;
  delete values.version;

  if (options.skipValidation === true) return { values, positionals };

  for (const [key, spec] of Object.entries(node.args)) {
    if (spec.kind === "positional" || values[key] !== undefined) continue;
    if (spec.default !== undefined) {
      values[key] = spec.default;
      continue;
    }
    if (spec.required === true) {
      const label =
        spec.short === undefined ? `--${kebab(key)}` : `-${spec.short}, --${kebab(key)}`;
      throw new UsageError(`option '${label}' is required`);
    }
  }

  // Work out, from the tail, how many tokens later positionals still need so a
  // repeated positional cannot swallow one that is required.
  const requiredAfter = new Map<string, number>();
  let remaining = 0;
  for (let position = node.positionals.length - 1; position >= 0; position--) {
    const entry = node.positionals[position];
    if (entry === undefined) continue;
    requiredAfter.set(entry.key, remaining);
    remaining += minimumCount(entry.spec);
  }

  let cursor = 0;
  for (const entry of node.positionals) {
    const { key, spec } = entry;
    const available = positionals.length - cursor;

    if (spec.multiple === true) {
      const take = Math.max(0, available - (requiredAfter.get(key) ?? 0));
      if (take === 0 && spec.required === true) {
        throw new UsageError(`missing required argument '<${key}>...'`);
      }
      values[key] = positionals.slice(cursor, cursor + take);
      cursor += take;
      continue;
    }

    if (available > (requiredAfter.get(key) ?? 0) || (minimumCount(spec) === 1 && available > 0)) {
      values[key] = positionals[cursor];
      cursor++;
      continue;
    }

    if (spec.default !== undefined) {
      values[key] = spec.default;
      continue;
    }

    if (minimumCount(spec) === 1) throw new UsageError(`missing required argument '<${key}>'`);
  }

  return { values, positionals: positionals.slice(cursor) };
};
