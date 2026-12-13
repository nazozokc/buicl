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
import { tokenize } from "./tokenize.ts";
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
}

/**
 * Parse `argv` against a compiled tree.
 *
 * @param root - The compiled root node.
 * @param argv - Arguments, without the runtime and script name.
 */
export const parseArgv = (root: CompiledNode, argv: readonly string[]): ParseResult => {
  const walked = walkTokens(root, tokenize(argv));
  const values = resolveOccurrences(walked.occurrences);

  // `--help` and `--version` must win over a missing argument.
  const help = values.help === true;
  const version = values.version === true;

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
  };
};
