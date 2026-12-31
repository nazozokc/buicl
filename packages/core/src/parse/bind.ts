/**
 * Binding resolved values to the declared arguments.
 *
 * By the time this runs every typed value exists; binding applies the
 * environment fallback, defaults, enforces required options and distributes
 * positional tokens across declared positional arguments. `--help` and
 * `--version` skip the checks: asking for the manual is not an invocation to
 * validate.
 */

import type { CompiledNode } from "../compile.ts";
import { InvalidValueError, UsageError } from "../errors.ts";
import type { Messages } from "../messages.ts";
import type { OptionArg, PositionalArg } from "../types.ts";
import { envNames, isRepeated, kebab } from "../util.ts";
import { coerceValue } from "./coerce.ts";

/** How many values a positional needs at minimum. */
const minimumCount = (spec: CompiledNode["positionals"][number]["spec"]): number => {
  if (spec.multiple === true) return spec.required === true ? 1 : 0;
  if (spec.required === false) return 0;
  if (spec.default !== undefined) return 0;
  return 1;
};

/** Parse the truthy/falsy spellings accepted for a boolean environment value. */
const booleanFromEnv = (raw: string): boolean | undefined => {
  const normalized = raw.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off"].includes(normalized)) return false;
  return undefined;
};

/** A found environment value; wrapped so `undefined` stays a valid result. */
interface EnvResult {
  readonly value: unknown;
}

/**
 * Read the first environment variable an option declares.
 *
 * The value is coerced exactly like a CLI token, so `PORT=nope` fails the same
 * way `--port nope` does.
 */
const readEnv = (
  key: string,
  spec: OptionArg,
  env: Readonly<Record<string, string | undefined>>,
  messages: Messages,
): EnvResult | undefined => {
  for (const name of envNames(spec)) {
    const raw = env[name];
    if (raw === undefined) continue;

    try {
      if (spec.kind === "boolean") {
        const parsed = booleanFromEnv(raw);
        if (parsed === undefined) {
          throw new InvalidValueError(`expected a boolean, got '${raw}'`);
        }
        return { value: parsed };
      }
      if (spec.kind === "count") {
        const parsed = Number(raw);
        if (!Number.isInteger(parsed) || parsed < 0) {
          throw new InvalidValueError(`expected a non-negative integer, got '${raw}'`);
        }
        return { value: parsed };
      }
      // The environment holds one token, so a repeated option still has to
      // produce an array: the value type never depends on where it came from.
      const coerced = coerceValue(key, spec, raw, messages);
      return { value: isRepeated(spec) ? [coerced] : coerced };
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new InvalidValueError(messages.envInvalid(name, `--${kebab(key)}`, detail));
    }
  }
  return undefined;
};

/** Check one positional token against its choices and length limits. */
const validatePositionalValue = (
  key: string,
  spec: PositionalArg,
  value: string,
  messages: Messages,
): string => {
  const subject = `argument '<${key}>'`;
  if (spec.choices !== undefined && !spec.choices.includes(value)) {
    throw new InvalidValueError(messages.invalidChoice(subject, spec.choices, value));
  }
  if (spec.min !== undefined && value.length < spec.min) {
    throw new InvalidValueError(messages.tooShort(subject, spec.min));
  }
  if (spec.max !== undefined && value.length > spec.max) {
    throw new InvalidValueError(messages.tooLong(subject, spec.max));
  }
  return value;
};

/** Validate an assigned positional, including every element of a repeated one. */
const validatePositional = (
  key: string,
  spec: PositionalArg,
  value: unknown,
  messages: Messages,
): void => {
  if (value === undefined) return;
  if (Array.isArray(value)) {
    for (const item of value) validatePositionalValue(key, spec, String(item), messages);
    return;
  }
  validatePositionalValue(key, spec, String(value), messages);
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
  /** Environment for the per-option fallback; empty when omitted. */
  readonly env?: Readonly<Record<string, string | undefined>>;
}

/**
 * Apply the environment fallback, defaults and positional assignment to
 * already-resolved values.
 *
 * @param node - The node the invocation ended on.
 * @param resolved - Coerced option values, still holding the builtins.
 * @param positionals - Positional tokens collected by the walk.
 * @param options - Whether the invocation needs validating at all, and the env.
 */
export const bindArguments = (
  node: CompiledNode,
  resolved: Readonly<Record<string, unknown>>,
  positionals: readonly string[],
  options: BindOptions = {},
): BoundArguments => {
  // Copy by key instead of spreading and `delete`-ing the builtins: deleting
  // keys pushes the object into V8's dictionary mode.
  const values: Record<string, unknown> = {};
  for (const key of Object.keys(resolved)) {
    if (key !== "help" && key !== "version") values[key] = resolved[key];
  }

  if (options.skipValidation === true) return { values, positionals };

  const env = options.env ?? {};
  const messages = node.messages;

  for (const key of Object.keys(node.args)) {
    const spec = node.args[key];
    if (spec === undefined || spec.kind === "positional" || values[key] !== undefined) continue;

    if (spec.env !== undefined) {
      const fromEnv = readEnv(key, spec, env, messages);
      if (fromEnv !== undefined) {
        values[key] = fromEnv.value;
        continue;
      }
    }

    if (spec.kind === "count") {
      values[key] = spec.default ?? 0;
      continue;
    }

    if (spec.default !== undefined) {
      values[key] = spec.default;
      continue;
    }

    if (spec.required === true) {
      const label =
        spec.short === undefined ? `--${kebab(key)}` : `-${spec.short}, --${kebab(key)}`;
      throw new UsageError(messages.missingOption(label));
    }
  }

  // Work out, from the tail, how many tokens later positionals still need so a
  // repeated positional cannot swallow one that is required.
  const requiredAfter: number[] = [];
  let remaining = 0;
  for (let position = node.positionals.length - 1; position >= 0; position--) {
    const entry = node.positionals[position];
    if (entry === undefined) continue;
    requiredAfter[position] = remaining;
    remaining += minimumCount(entry.spec);
  }

  let cursor = 0;
  for (let position = 0; position < node.positionals.length; position++) {
    const entry = node.positionals[position];
    if (entry === undefined) continue;
    const { key, spec } = entry;
    const available = positionals.length - cursor;
    const after = requiredAfter[position] ?? 0;

    if (spec.multiple === true) {
      const take = Math.max(0, available - after);
      if (take === 0 && spec.required === true) {
        throw new UsageError(messages.missingArgument(`<${key}>...`));
      }
      values[key] = positionals.slice(cursor, cursor + take).map((item) =>
        validatePositionalValue(key, spec, item, messages),
      );
      cursor += take;
      continue;
    }

    if (available > after || (minimumCount(spec) === 1 && available > 0)) {
      values[key] = validatePositionalValue(key, spec, positionals[cursor] as string, messages);
      cursor++;
      continue;
    }

    if (spec.default !== undefined) {
      values[key] = spec.default;
      continue;
    }

    if (minimumCount(spec) === 1) {
      throw new UsageError(messages.missingArgument(`<${key}>`));
    }
  }

  // Defaults bypassed the token path above, so check them too.
  for (const entry of node.positionals) {
    validatePositional(entry.key, entry.spec, values[entry.key], messages);
  }

  return { values, positionals: positionals.slice(cursor) };
};
