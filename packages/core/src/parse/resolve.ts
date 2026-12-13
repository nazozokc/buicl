/**
 * Parsing `argv` against the compiled tree.
 *
 * This module composes the stages: the walk resolves the command path and
 * collects raw occurrences, occurrence resolution coerces option values, and
 * binding applies defaults and positional assignment. What `argv` intends
 * (`--help`, `--version`) is decided in `intent.ts` before any of that.
 */

import type { CompiledNode } from "../compile.ts";
import { bindArguments } from "./bind.ts";
import { resolveOccurrences } from "./coerce.ts";
import { requestsHelp, requestsVersion, resolvePath } from "./intent.ts";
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
  /** Unknown option tokens accepted by a `passthrough` command. */
  readonly passthrough: readonly string[];
  readonly help: boolean;
  readonly version: boolean;
  /** Command path named by an implicit `help` subcommand, when one was typed. */
  readonly helpPath: readonly string[] | undefined;
}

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
      passthrough: [],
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
    passthrough: walked.passthrough,
    help,
    version,
    helpPath: walked.helpPath,
  };
};
