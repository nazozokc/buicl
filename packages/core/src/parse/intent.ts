/**
 * What `argv` asks for, independent of whether the rest of it is valid.
 *
 * `--help` and `--version` are requests, not invocations: a typo elsewhere must
 * not stop them. Detecting that is a token-level question, so it lives here
 * rather than in the parser that composes the stages.
 */

import type { CompiledNode, OptionEntry } from "../compile.ts";
import { isSwitch, isValueLike } from "../util.ts";
import type { Token } from "./tokenize.ts";

/**
 * Whether `argv` asked for the manual, ignoring whether the rest of it makes
 * sense.
 */
export const requestsHelp = (tokens: readonly Token[]): boolean =>
  tokens.some((token) =>
    token.kind === "long"
      ? token.name === "help" && token.value === undefined
      : // `-h` and any bundle starting with `h` (`-hv`, `-hV`) request help.
        // A later `h` can be the value of a preceding option, so it is left to
        // the schema-aware occurrence check once the walk succeeds.
        token.kind === "short" &&
        token.value === undefined &&
        token.chars.charAt(0) === "h",
  );

/** Whether `argv` asked for the version, ignoring the rest of it. */
export const requestsVersion = (tokens: readonly Token[]): boolean =>
  tokens.some((token) =>
    token.kind === "long"
      ? token.name === "version" && token.value === undefined
      : token.kind === "short" &&
        token.value === undefined &&
        token.chars.charAt(0) === "V",
  );

/**
 * Find the deepest command the tokens name, without validating options.
 *
 * Used when a help request has to survive a malformed invocation (`hello
 * --lat nope --help` should still show `hello`'s manual rather than the
 * root's) and by shell completion to locate the level being completed.
 *
 * Option values are skipped using the compiled specs: a value that happens to
 * equal a command name (`--env prod` where `prod` is also a subcommand) must
 * not descend into that command.
 */
export const resolvePath = (root: CompiledNode, tokens: readonly Token[]): readonly string[] => {
  const path: string[] = [];
  let node = root;

  // At the root an option may belong to the default command, so consult its
  // specs too when deciding whether the next token is a value.
  const defaultNode =
    node === root && root.defaultCommand !== undefined
      ? root.children.get(root.defaultCommand)
      : undefined;

  const longEntry = (name: string): OptionEntry | undefined =>
    node.longs.get(name) ?? (node === root ? defaultNode?.longs.get(name) : undefined);

  const shortEntry = (character: string): OptionEntry | undefined =>
    node.shorts.get(character) ?? (node === root ? defaultNode?.shorts.get(character) : undefined);

  /** Whether a long token without `=` consumes the following token as its value. */
  const longTakesValue = (name: string): boolean => {
    const entry = longEntry(name);
    return entry !== undefined && !isSwitch(entry.spec);
  };

  /** Whether a short bundle without an inline value consumes the next token. */
  const shortTakesNextValue = (token: Extract<Token, { kind: "short" }>): boolean => {
    if (token.value !== undefined) return false;
    for (let offset = 0; offset < token.chars.length; offset++) {
      const character = token.chars.charAt(offset);
      const entry = shortEntry(character);
      if (entry === undefined) return false;
      if (isSwitch(entry.spec)) continue;
      // A value-taking char with a remainder uses that remainder as the value;
      // only a char at the end of the bundle consumes the next token.
      return token.chars.slice(offset + 1) === "";
    }
    return false;
  };

  let index = 0;
  while (index < tokens.length) {
    const token = tokens[index];
    if (token === undefined) break;
    if (token.kind === "terminator") break;

    if (token.kind === "long" || token.kind === "short") {
      const takesValue =
        token.kind === "long"
          ? token.value === undefined && longTakesValue(token.name)
          : shortTakesNextValue(token);
      const next = tokens[index + 1];
      if (
        takesValue &&
        next !== undefined &&
        next.kind !== "terminator" &&
        isValueLike(next.raw)
      ) {
        // Skip the option and the token that is its value.
        index += 2;
        continue;
      }
      index++;
      continue;
    }

    // A positional token names a subcommand when it matches a child.
    const child = node.children.get(token.raw);
    if (child === undefined) break;
    node = child;
    path.push(child.key);
    index++;
  }

  return path;
};
