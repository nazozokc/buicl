/**
 * Resolving tokens against the compiled tree.
 *
 * The walk resolves the command path and the arguments in one pass, because
 * both depend on each other: whether `--verbose` consumes the next token
 * depends on the command that is in scope at that point, and the command can
 * only be known once its name is seen. Descending as soon as a name matches
 * keeps the scope exact and avoids a second guess.
 */

import type { CompiledNode } from "../compile.ts";
import {
  InvalidValueError,
  UnknownCommandError,
  UnknownOptionError,
  UsageError,
} from "../errors.ts";
import { didYouMean } from "../suggest.ts";
import type { OptionArg } from "../types.ts";
import { isRepeated, isValueLike, kebab } from "../util.ts";
import { type Token, tokenize } from "./tokenize.ts";

/** The outcome of one successful parse. */
export interface ParseResult {
  readonly node: CompiledNode;
  readonly path: readonly string[];
  readonly values: Record<string, unknown>;
  /** Positional tokens no declared argument claimed. */
  readonly positionals: readonly string[];
  /** Everything after `--`. */
  readonly rest: readonly string[];
  readonly help: boolean;
  readonly version: boolean;
}

interface Occurrence {
  readonly key: string;
  readonly spec: OptionArg;
  readonly value: string | boolean;
}

const unknownLong = (node: CompiledNode, typed: string): UnknownOptionError => {
  const candidates = [...node.longs.keys()].map((name) => `--${name}`);
  for (const [key, spec] of Object.entries(node.args)) {
    if (spec.kind === "boolean" && spec.negatable !== false) candidates.push(`--no-${kebab(key)}`);
  }
  return new UnknownOptionError(typed, didYouMean(typed, candidates));
};

const unknownShort = (node: CompiledNode, typed: string): UnknownOptionError =>
  new UnknownOptionError(
    typed,
    didYouMean(
      typed,
      [...node.shorts.keys()].map((character) => `-${character}`),
    ),
  );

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

/** How many values a positional needs at minimum. */
const minimumCount = (spec: CompiledNode["positionals"][number]["spec"]): number => {
  if (spec.multiple === true) return spec.required === true ? 1 : 0;
  if (spec.required === false) return 0;
  if (spec.default !== undefined) return 0;
  return 1;
};

/**
 * Try to take the next token as an option value.
 *
 * Accepts ordinary positionals that look value-like, plus short tokens that
 * look like negative numbers (or other value-like forms) when their first
 * character is not a known short option in the current command. This keeps
 * `--lat -33.86` and `-l -33.86` working without treating real flags as values.
 */
const consumeValue = (
  tokens: readonly Token[],
  index: number,
  node: CompiledNode,
): { value: string | undefined; nextIndex: number } => {
  const next = tokens[index + 1];
  if (next === undefined) return { value: undefined, nextIndex: index };

  if (next.kind === "positional" && isValueLike(next.raw)) {
    return { value: next.raw, nextIndex: index + 1 };
  }

  if (next.kind === "short" && isValueLike(next.raw)) {
    const first = next.chars.charAt(0);
    if (node.shorts.get(first) === undefined) {
      return { value: next.raw, nextIndex: index + 1 };
    }
  }

  return { value: undefined, nextIndex: index };
};

/**
 * Parse `argv` against a compiled tree.
 *
 * @param root - The compiled root node.
 * @param argv - Arguments, without the runtime and script name.
 */
export const parseArgv = (root: CompiledNode, argv: readonly string[]): ParseResult => {
  const tokens = tokenize(argv);
  const path: string[] = [];
  const positionals: string[] = [];
  const rest: string[] = [];
  const occurrences: Occurrence[] = [];

  let node = root;
  let literal = false;
  let index = 0;

  while (index < tokens.length) {
    const token = tokens[index];
    if (token === undefined) break;

    if (token.kind === "terminator") {
      literal = true;
      index++;
      continue;
    }

    if (token.kind === "positional") {
      if (literal) {
        rest.push(token.raw);
        index++;
        continue;
      }

      const child = node.children.get(token.raw);
      if (child !== undefined) {
        node = child;
        path.push(child.key);
        index++;
        continue;
      }

      // A level that has subcommands accepts no positionals of its own, so an
      // unmatched token is a mistyped command rather than an extra argument.
      if (node.children.size > 0) {
        throw new UnknownCommandError(token.raw, didYouMean(token.raw, [...node.children.keys()]));
      }

      positionals.push(token.raw);
      index++;
      continue;
    }

    if (token.kind === "long") {
      let entry = node.longs.get(token.name);
      let negated = false;

      if (entry === undefined && token.name.startsWith("no-")) {
        const base = node.longs.get(token.name.slice(3));
        if (base !== undefined && base.spec.kind === "boolean" && base.spec.negatable !== false) {
          entry = base;
          negated = true;
        }
      }

      if (entry === undefined) throw unknownLong(node, `--${token.name}`);

      if (negated) {
        if (token.value !== undefined) {
          throw new UsageError(`'--${token.name}' does not take a value`);
        }
        occurrences.push({ key: entry.key, spec: entry.spec, value: false });
        index++;
        continue;
      }

      if (entry.spec.kind === "boolean") {
        if (token.value !== undefined) {
          throw new UsageError(`'--${token.name}' does not take a value`);
        }
        occurrences.push({ key: entry.key, spec: entry.spec, value: true });
        index++;
        continue;
      }

      let value = token.value;
      if (value === undefined) {
        const consumed = consumeValue(tokens, index, node);
        value = consumed.value;
        index = consumed.nextIndex;
      }
      if (value === undefined) throw new UsageError(`option '--${token.name}' needs a value`);

      occurrences.push({ key: entry.key, spec: entry.spec, value });
      index++;
      continue;
    }

    // Short options arrive as a character bundle; unpack it against the schema.
    const first = token.chars.charAt(0);
    if (node.shorts.get(first) === undefined) {
      if (token.value !== undefined) throw unknownShort(node, `-${first}`);
      // Not a known flag: `-33.86` is a latitude, not an option.
      if (literal) rest.push(token.raw);
      else positionals.push(token.raw);
      index++;
      continue;
    }

    for (let offset = 0; offset < token.chars.length; offset++) {
      const character = token.chars.charAt(offset);
      const entry = node.shorts.get(character);
      if (entry === undefined) throw unknownShort(node, `-${character}`);

      if (entry.spec.kind === "boolean") {
        if (token.value !== undefined) {
          throw new UsageError(`option '-${character}' does not take a value`);
        }
        occurrences.push({ key: entry.key, spec: entry.spec, value: true });
        continue;
      }

      const remainder = token.chars.slice(offset + 1);
      let value = token.value;
      if (value === undefined) {
        if (remainder !== "") {
          value = remainder;
        } else {
          const consumed = consumeValue(tokens, index, node);
          value = consumed.value;
          index = consumed.nextIndex;
        }
      }
      if (value === undefined) throw new UsageError(`option '-${character}' needs a value`);

      occurrences.push({ key: entry.key, spec: entry.spec, value });
      break;
    }
    index++;
  }

  const values: Record<string, unknown> = {};

  for (const occurrence of occurrences) {
    const { key, spec, value } = occurrence;
    const coerced = coerce(key, spec, value);
    if (isRepeated(spec)) {
      const collected = Array.isArray(values[key]) ? (values[key] as unknown[]) : [];
      collected.push(coerced);
      values[key] = collected;
    } else {
      values[key] = coerced;
    }
  }

  // `--help` and `--version` must win over a missing argument: asking for the
  // manual is not an invocation to validate.
  const help = values.help === true;
  const version = values.version === true;

  let extra: readonly string[] = positionals;

  if (!help && !version) {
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

      if (available > (requiredAfter.get(key) ?? 0)) {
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

    extra = positionals.slice(cursor);
  }

  delete values.help;
  delete values.version;

  return {
    node,
    path,
    values,
    positionals: extra,
    rest,
    help,
    version,
  };
};
