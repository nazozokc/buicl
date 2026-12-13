/**
 * What `argv` asks for, independent of whether the rest of it is valid.
 *
 * `--help` and `--version` are requests, not invocations: a typo elsewhere must
 * not stop them. Detecting that is a token-level question, so it lives here
 * rather than in the parser that composes the stages.
 */

import type { CompiledNode } from "../compile.ts";
import type { Token } from "./tokenize.ts";

/**
 * Whether `argv` asked for the manual, ignoring whether the rest of it makes
 * sense.
 */
export const requestsHelp = (tokens: readonly Token[]): boolean =>
  tokens.some((token) =>
    token.kind === "long"
      ? token.name === "help" && token.value === undefined
      : token.kind === "short" && token.chars === "h" && token.value === undefined,
  );

/** Whether `argv` asked for the version, ignoring the rest of it. */
export const requestsVersion = (tokens: readonly Token[]): boolean =>
  tokens.some((token) =>
    token.kind === "long"
      ? token.name === "version" && token.value === undefined
      : token.kind === "short" && token.chars === "V" && token.value === undefined,
  );

/**
 * Find the deepest command the tokens name, without validating options.
 *
 * Used only when a help request has to survive a malformed invocation: `hello
 * --lat nope --help` should still show `hello`'s manual rather than the root's.
 */
export const resolvePath = (root: CompiledNode, tokens: readonly Token[]): readonly string[] => {
  const path: string[] = [];
  let node = root;
  for (const token of tokens) {
    if (token.kind === "terminator") break;
    if (token.kind !== "positional") continue;
    const child = node.children.get(token.raw);
    if (child === undefined) break;
    node = child;
    path.push(child.key);
  }
  return path;
};
