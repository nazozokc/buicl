/**
 * Turning raw occurrences into typed values.
 *
 * This is the only place option values are checked against their specs, so the
 * walk can stay schema-free about values and the binder can assume every value
 * it sees is already the right type.
 */

import { InvalidValueError } from "../errors.ts";
import { defaultMessages } from "../messages.ts";
import type { Messages } from "../messages.ts";
import type { OptionArg, StringArg } from "../types.ts";
import { isRepeated, kebab } from "../util.ts";
import type { Occurrence } from "./walk.ts";

/**
 * Check a string against its choices, length limits and pattern.
 *
 * Shared with the environment fallback, so `--out` and `OUT` accept exactly the
 * same values.
 *
 * @param key - Spec name, used in the message.
 * @param spec - The string spec being satisfied.
 * @param text - The value to check.
 * @param messages - Catalog for the error text.
 */
export const validateString = (
  key: string,
  spec: StringArg,
  text: string,
  messages: Messages = defaultMessages,
): string => {
  // Formatting `subject` runs a regex replace, so only build it when throwing.
  if (spec.choices !== undefined && !spec.choices.includes(text)) {
    throw new InvalidValueError(
      messages.invalidChoice(`option '--${kebab(key)}'`, spec.choices, text),
    );
  }
  if (spec.min !== undefined && text.length < spec.min) {
    throw new InvalidValueError(messages.tooShort(`option '--${kebab(key)}'`, spec.min));
  }
  if (spec.max !== undefined && text.length > spec.max) {
    throw new InvalidValueError(messages.tooLong(`option '--${kebab(key)}'`, spec.max));
  }
  if (spec.pattern !== undefined) {
    // A global/sticky pattern carries `lastIndex` between calls; reset it so the
    // same spec validates every occurrence the same way.
    spec.pattern.lastIndex = 0;
    if (!spec.pattern.test(text)) {
      throw new InvalidValueError(
        messages.patternMismatch(`option '--${kebab(key)}'`, String(spec.pattern), text),
      );
    }
  }
  return text;
};

/**
 * Coerce one raw option value.
 *
 * Counters are handled by the caller, which accumulates them; booleans only
 * accept `true`/`false`.
 *
 * @param key - Spec name.
 * @param spec - The option spec.
 * @param raw - The token value, or a boolean for switches.
 * @param messages - Catalog for the error text.
 */
export const coerceValue = (
  key: string,
  spec: OptionArg,
  raw: string | boolean,
  messages: Messages = defaultMessages,
): unknown => {
  if (spec.kind === "boolean") return raw === true;
  if (spec.kind === "count") return true;

  const text = String(raw);

  if (spec.kind === "custom") {
    try {
      return spec.parse(text);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new InvalidValueError(messages.customInvalid(`option '--${kebab(key)}'`, detail));
    }
  }

  if (spec.kind === "string") return validateString(key, spec, text, messages);

  const parsed = text.trim() === "" ? Number.NaN : Number(text);
  if (!Number.isFinite(parsed)) {
    throw new InvalidValueError(messages.invalidNumber(`option '--${kebab(key)}'`, text));
  }
  if (spec.min !== undefined && parsed < spec.min) {
    throw new InvalidValueError(messages.belowMin(`option '--${kebab(key)}'`, spec.min));
  }
  if (spec.max !== undefined && parsed > spec.max) {
    throw new InvalidValueError(messages.aboveMax(`option '--${kebab(key)}'`, spec.max));
  }
  return parsed;
};

/**
 * Coerce occurrences into a value table.
 *
 * A repeated option collects into an array in the order typed; for a scalar
 * option the last occurrence wins. A counter adds one per occurrence.
 *
 * @param occurrences - Options as typed, in command-line order.
 * @param messages - Catalog for the error text.
 */
export const resolveOccurrences = (
  occurrences: readonly Occurrence[],
  messages: Messages = defaultMessages,
): Record<string, unknown> => {
  const values: Record<string, unknown> = {};

  for (const { key, spec, value } of occurrences) {
    if (spec.kind === "count") {
      const current = typeof values[key] === "number" ? values[key] : 0;
      values[key] = current + 1;
      continue;
    }

    const coerced = coerceValue(key, spec, value, messages);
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
