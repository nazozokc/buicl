/**
 * Parsing `argv` against the compiled tree.
 *
 * This module composes the three stages: the walk resolves the command path and
 * collects raw occurrences, occurrence resolution coerces option values, and
 * binding applies defaults and positional assignment.
 */

import type { CompiledNode } from "../compile.ts";
import { bindArguments } from "./bind.ts";
import { resolveOccurrences } from "./coerce.ts";
import { type Token, tokenize } from "./tokenize.ts";
import { walkTokens } from "./walk.ts";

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
  /** Command path named by an implicit `help` subcommand, when one was typed. */
  readonly helpPath: readonly string[] | undefined;
}

/**
 * Whether `argv` asked for the manual, ignoring whether the rest of it makes
 * sense.
 *
 * Parsing has to know this before it validates anything: `--help` turns a
 * malformed invocation into a request to read the manual, not an error.
 */
const requestsHelp = (tokens: readonly Token[]): boolean =>
  tokens.some((token) =>
    token.kind === "long"
      ? token.name === "help" && token.value === undefined
      : token.kind === "short" && token.chars === "h" && token.value === undefined,
  );

const requestsVersion = (tokens: readonly Token[]): boolean =>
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
const resolvePath = (root: CompiledNode, tokens: readonly Token[]): readonly string[] => {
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

/**
 * Parse `argv` against a compiled tree.
 *
 * @param root - The compiled root node.
 * @param argv - Arguments, without the runtime and script name.
 */
export const parseArgv = (root: CompiledNode, argv: readonly string[]): ParseResult => {
  const tokens = tokenize(argv);
  const wantsHelp = requestsHelp(tokens);
  // A versionless CLI has no `version` builtin at all, so `--version` is an
  // unknown option there rather than a request to rescue.
  const wantsVersion = root.longs.has("version") && requestsVersion(tokens);

  let walked: ReturnType<typeof walkTokens>;
  try {
    walked = walkTokens(root, tokens);
  } catch (error) {
    // `--help` and `--version` are requests, not invocations: a typo elsewhere
    // must not stop them.
    if (!wantsHelp && !wantsVersion) throw error;
    return {
      node: root,
      path: resolvePath(root, tokens),
      values: {},
      positionals: [],
      rest: [],
      help: wantsHelp,
      version: wantsVersion,
      helpPath: undefined,
    };
  }

  let values: Record<string, unknown>;
  try {
    values = resolveOccurrences(walked.occurrences);
  } catch (error) {
    if (!wantsHelp && !wantsVersion) throw error;
    values = {};
  }

  // `--help` and `--version` must win over a missing argument.
  const help = values.help === true || walked.helpPath !== undefined || wantsHelp;
  const version = values.version === true || wantsVersion;

  const bound = bindArguments(walked.node, values, walked.positionals, {
    skipValidation: help || version,
  });

  return {
    node: walked.node,
    path: walked.path,
    values: bound.values,
    positionals: bound.positionals,
    rest: walked.rest,
    help,
    version,
    helpPath: walked.helpPath,
  };
};
