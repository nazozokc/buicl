/**
 * Walking tokens against the compiled tree.
 *
 * The walk resolves the command path and collects raw option occurrences in one
 * pass, because both depend on each other: whether `--verbose` consumes the next
 * token depends on the command that is in scope at that point, and the command
 * can only be known once its name is seen. Descending as soon as a name matches
 * keeps the scope exact and avoids a second guess.
 *
 * Nothing here coerces values or applies defaults; the walk only says what was
 * typed and where it landed.
 */

import type { CompiledNode } from "../compile.ts";
import { UnknownCommandError, UnknownOptionError, UsageError } from "../errors.ts";
import { didYouMean } from "../suggest.ts";
import type { OptionArg } from "../types.ts";
import { isSwitch, isValueLike, kebab } from "../util.ts";
import type { Token } from "./tokenize.ts";

/** One option as typed, before it becomes a typed value. */
export interface Occurrence {
  readonly key: string;
  readonly spec: OptionArg;
  readonly value: string | boolean;
}

/** What the token walk found, before values are resolved. */
export interface WalkResult {
  /** The node the invocation ended on. */
  readonly node: CompiledNode;
  readonly path: readonly string[];
  /** Every node visited, root first: deprecation warnings need the ancestors. */
  readonly trail: readonly CompiledNode[];
  /** Positional tokens no declared argument has claimed yet. */
  readonly positionals: readonly string[];
  /** Everything after `--`. */
  readonly rest: readonly string[];
  /** Unknown option tokens accepted by a `passthrough` command. */
  readonly passthrough: readonly string[];
  readonly occurrences: readonly Occurrence[];
  /**
   * The command path named by an implicit `help` subcommand, if one was typed.
   *
   * `tag help add` sets this to `["tag", "add"]`; `--help` leaves it undefined.
   */
  readonly helpPath: readonly string[] | undefined;
}

const unknownLong = (node: CompiledNode, typed: string): UnknownOptionError => {
  const candidates = [...node.longs.keys()].map((name) => `--${name}`);
  for (const [key, spec] of Object.entries(node.args)) {
    if (spec.kind === "boolean" && spec.negatable !== false) candidates.push(`--no-${kebab(key)}`);
  }
  return new UnknownOptionError(typed, didYouMean(typed, candidates), node.messages);
};

const unknownShort = (node: CompiledNode, typed: string): UnknownOptionError =>
  new UnknownOptionError(
    typed,
    didYouMean(
      typed,
      [...node.shorts.keys()].map((character) => `-${character}`),
    ),
    node.messages,
  );

const consumeValue = (
  tokens: readonly Token[],
  index: number,
): { value: string | undefined; nextIndex: number } => {
  const next = tokens[index + 1];
  // A negative number tokenizes as a short option (`-33.86`), so the token kind
  // cannot decide this: `isValueLike` does, and it is checked against the raw
  // spelling so `--lat -33.86` keeps working.
  if (next !== undefined && next.kind !== "terminator" && isValueLike(next.raw)) {
    return { value: next.raw, nextIndex: index + 1 };
  }
  return { value: undefined, nextIndex: index };
};

/**
 * Reject options collected for the command we are leaving.
 *
 * `tag --mode hello add` used to let `tag`'s `mode: string` flow into `add`,
 * where the same name may be declared as a boolean or not at all. Only options
 * the child actually inherits (globals and builtins, shared by reference) may
 * cross the boundary.
 */
const assertOptionsApply = (occurrences: readonly Occurrence[], child: CompiledNode): void => {
  for (const occurrence of occurrences) {
    if (child.args[occurrence.key] === occurrence.spec) continue;
    throw new UsageError(child.messages.optionDoesNotApply(`--${kebab(occurrence.key)}`, child.key), {
      hint: child.messages.optionDoesNotApplyHint(child.key),
    });
  }
};

/**
 * Walk `tokens`, descending through the command tree as names appear.
 *
 * @param root - The compiled root node.
 * @param tokens - Lexical tokens from `tokenize`.
 */
export const walkTokens = (root: CompiledNode, tokens: readonly Token[]): WalkResult => {
  const path: string[] = [];
  const trail: CompiledNode[] = [root];
  const positionals: string[] = [];
  const rest: string[] = [];
  const passthrough: string[] = [];
  const occurrences: Occurrence[] = [];
  const defaultCommand = root.defaultCommand;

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
        assertOptionsApply(occurrences, child);
        node = child;
        path.push(child.key);
        trail.push(child);
        index++;
        continue;
      }

      // `help <command>` is a routing shortcut on every group, not just the
      // root, so `tag help add` means the same thing as `help tag add`.
      if (token.raw === "help" && node.children.size > 0) {
        // Only the names before the first option are a command path: after a
        // flag, a bare word is that flag's value, not a subcommand.
        const target: string[] = [];
        for (const remaining of tokens.slice(index + 1)) {
          if (remaining.kind === "terminator" || remaining.raw.startsWith("-")) break;
          target.push(remaining.raw);
        }
        return {
          node,
          path,
          trail,
          positionals,
          rest,
          passthrough,
          occurrences,
          helpPath: [...path, ...target],
        };
      }

      // A level that has subcommands accepts no positionals of its own, so an
      // unmatched token is a mistyped command rather than an extra argument.
      if (node.children.size > 0) {
        // At the root, an unmatched token belongs to the default command:
        // descend without consuming it and let the child scope decide.
        const fallback = node === root ? root.children.get(defaultCommand ?? "") : undefined;
        if (fallback !== undefined) {
          assertOptionsApply(occurrences, fallback);
          node = fallback;
          path.push(fallback.key);
          trail.push(fallback);
          continue;
        }
        throw new UnknownCommandError(
          token.raw,
          didYouMean(token.raw, [...node.children.keys()]),
          node.messages,
        );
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

      if (entry === undefined) {
        // The option may belong to the default command: `app --port 3000` is
        // `app <default> --port 3000`. Descend without consuming the token and
        // let the child scope decide.
        const fallback = node === root ? root.children.get(defaultCommand ?? "") : undefined;
        if (fallback !== undefined) {
          assertOptionsApply(occurrences, fallback);
          node = fallback;
          path.push(fallback.key);
          trail.push(fallback);
          continue;
        }
        if (node.passthrough) {
          passthrough.push(token.raw);
          index++;
          continue;
        }
        throw unknownLong(node, `--${token.name}`);
      }

      if (negated) {
        if (token.value !== undefined) {
          throw new UsageError(node.messages.optionTakesNoValue(`--${token.name}`));
        }
        occurrences.push({ key: entry.key, spec: entry.spec, value: false });
        index++;
        continue;
      }

      if (isSwitch(entry.spec)) {
        if (token.value !== undefined) {
          throw new UsageError(node.messages.optionTakesNoValue(`--${token.name}`));
        }
        occurrences.push({ key: entry.key, spec: entry.spec, value: true });
        index++;
        continue;
      }

      let value = token.value;
      if (value === undefined) {
        const consumed = consumeValue(tokens, index);
        value = consumed.value;
        index = consumed.nextIndex;
      }
      if (value === undefined) {
        throw new UsageError(node.messages.optionNeedsValue(`--${token.name}`));
      }

      occurrences.push({ key: entry.key, spec: entry.spec, value });
      index++;
      continue;
    }

    // Short options arrive as a character bundle; unpack it against the schema.
    const first = token.chars.charAt(0);
    if (node.shorts.get(first) === undefined) {
      // Not a known flag: `-33.86` is a latitude, not an option. A typo such as
      // `-L` is still an unknown option, not a positional.
      if (token.value === undefined && isValueLike(token.raw)) {
        if (literal) rest.push(token.raw);
        else positionals.push(token.raw);
        index++;
        continue;
      }
      // Like a long option, a short one may belong to the default command.
      const fallback = node === root ? root.children.get(defaultCommand ?? "") : undefined;
      if (fallback !== undefined) {
        assertOptionsApply(occurrences, fallback);
        node = fallback;
        path.push(fallback.key);
        trail.push(fallback);
        continue;
      }
      if (node.passthrough) {
        passthrough.push(token.raw);
        index++;
        continue;
      }
      throw unknownShort(node, `-${first}`);
    }

    // A passthrough command keeps an unknown bundle whole: drop any boolean
    // occurrence already collected from it and restore a consumed value token.
    const occurrenceMark = occurrences.length;
    const indexMark = index;

    let retry = false;

    for (let offset = 0; offset < token.chars.length; offset++) {
      const character = token.chars.charAt(offset);
      const entry = node.shorts.get(character);
      if (entry === undefined) {
        // The rest of the bundle may be the default command's: undo what this
        // bundle already produced and read it again in the child scope.
        const fallback = node === root ? root.children.get(defaultCommand ?? "") : undefined;
        if (fallback !== undefined) {
          occurrences.length = occurrenceMark;
          index = indexMark;
          assertOptionsApply(occurrences, fallback);
          node = fallback;
          path.push(fallback.key);
          trail.push(fallback);
          retry = true;
          break;
        }
        if (node.passthrough) {
          occurrences.length = occurrenceMark;
          index = indexMark;
          passthrough.push(token.raw);
          break;
        }
        throw unknownShort(node, `-${character}`);
      }

      if (isSwitch(entry.spec)) {
        // `-vn=5`: the `=5` belongs to the value-taking option at the end of
        // the bundle, not to each preceding boolean.
        const isLast = offset === token.chars.length - 1;
        if (isLast && token.value !== undefined) {
          throw new UsageError(node.messages.optionTakesNoValue(`-${character}`));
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
          const consumed = consumeValue(tokens, index);
          value = consumed.value;
          index = consumed.nextIndex;
        }
      }
      if (value === undefined) {
        throw new UsageError(node.messages.optionNeedsValue(`-${character}`));
      }

      occurrences.push({ key: entry.key, spec: entry.spec, value });
      break;
    }
    if (retry) continue;
    index++;
  }

  // A bare invocation (or one carrying only global options) dispatches to the
  // default command, unless the user asked for help/version or the root runs.
  const askedBuiltin = occurrences.some(
    (occurrence) => occurrence.key === "help" || occurrence.key === "version",
  );
  if (
    node === root &&
    defaultCommand !== undefined &&
    node.run === undefined &&
    !askedBuiltin
  ) {
    const fallback = root.children.get(defaultCommand);
    if (fallback !== undefined) {
      assertOptionsApply(occurrences, fallback);
      node = fallback;
      path.push(fallback.key);
      trail.push(fallback);
    }
  }

  return { node, path, trail, positionals, rest, passthrough, occurrences, helpPath: undefined };
};
