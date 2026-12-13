/**
 * Turning raw occurrences into typed values.
 *
 * This is the only place option values are checked against their specs, so the
 * walk can stay schema-free about values and the binder can assume every value
 * it sees is already the right type.
 */

import { InvalidValueError } from "../errors.ts";
import type { OptionArg } from "../types.ts";
import { isRepeated, kebab } from "../util.ts";
import type { Occurrence } from "./walk.ts";

const coerce = (key: string, spec: OptionArg, raw: string | boolean): unknown => {
  if (spec.kind === "boolean") return raw === true;

  const text = String(raw);
  if (spec.kind === "string") {
    if (spec.choices !== undefined && !spec.choices.includes(text)) {
      throw new InvalidValueError(
        `option '--${kebab(key)}' must be one of ${spec.choices.join(", ")} (got '${text}')`,
      );
    }
    return text;
  }

  const parsed = text.trim() === "" ? Number.NaN : Number(text);
  if (!Number.isFinite(parsed)) {
    throw new InvalidValueError(`option '--${kebab(key)}' expects a number, got '${text}'`);
  }
  if (spec.min !== undefined && parsed < spec.min) {
    throw new InvalidValueError(`option '--${kebab(key)}' must be at least ${spec.min}`);
  }
  if (spec.max !== undefined && parsed > spec.max) {
    throw new InvalidValueError(`option '--${kebab(key)}' must be at most ${spec.max}`);
  }
  return parsed;
};

/**
 * Coerce occurrences into a value table.
 *
 * A repeated option collects into an array in the order typed; for a scalar
 * option the last occurrence wins.
 *
 * @param occurrences - Options as typed, in command-line order.
 */
export const resolveOccurrences = (occurrences: readonly Occurrence[]): Record<string, unknown> => {
  const values: Record<string, unknown> = {};

  for (const { key, spec, value } of occurrences) {
    const coerced = coerce(key, spec, value);
    if (isRepeated(spec)) {
      const collected = Array.isArray(values[key]) ? (values[key] as unknown[]) : [];
      collected.push(coerced);
      values[key] = collected;
    } else {
      values[key] = coerced;
    }
  }

  return values;
};
