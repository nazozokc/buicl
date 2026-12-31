/**
 * Parsing `argv` against the compiled tree.
 *
 * This module composes the stages: the walk resolves the command path and
 * collects raw occurrences, occurrence resolution coerces option values, and
 * binding applies defaults and positional assignment. What `argv` intends
 * (`--help`, `--version`) is decided in `intent.ts` before any of that.
 */

import type { CompiledNode } from "../compile.ts";
import { kebab } from "../util.ts";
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
  /** Warnings about deprecated options and commands that were used. */
  readonly deprecations: readonly string[];
}

/** Collect one warning per deprecated option or command that was actually used. */
const deprecationWarnings = (walked: ReturnType<typeof walkTokens>): readonly string[] => {
  const warnings: string[] = [];
  // Sets are allocated only when a deprecated spec/command is actually seen:
  // most invocations have none, and the Sets would just feed GC.
  let seen: Set<string> | undefined;
  const messages = walked.node.messages;
  for (const { key, spec } of walked.occurrences) {
    if (spec.deprecated === undefined || spec.deprecated === false) continue;
    seen ??= new Set<string>();
    if (seen.has(key)) continue;
    seen.add(key);
    const reason = typeof spec.deprecated === "string" ? spec.deprecated : undefined;
    warnings.push(messages.deprecatedOption(`--${kebab(key)}`, reason));
  }

  // Every command on the way in can be deprecated, not only the one that ran:
  // `app old sub` should still warn about `old`.
  let seenCommands: Set<string> | undefined;
  for (const node of walked.trail) {
    const command = node.deprecated;
    if (command === undefined || command === false) continue;
    seenCommands ??= new Set<string>();
    if (seenCommands.has(node.key)) continue;
    seenCommands.add(node.key);
    const reason = typeof command === "string" ? command : undefined;
    warnings.push(messages.deprecatedCommand(node.names[0] ?? node.key, reason));
  }

  return warnings;
};

/**
 * Parse `argv` against a compiled tree.
 *
 * @param root - The compiled root node.
 * @param argv - Arguments, without the runtime and script name.
 * @param env - Environment for the per-option fallback; defaults to empty.
 */
export const parseArgv = (
  root: CompiledNode,
  argv: readonly string[],
  env: Readonly<Record<string, string | undefined>> = {},
): ParseResult => {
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
      deprecations: [],
    };
  }

  // The walk already decoded short bundles against the real schema, so an
  // occurrence here is unambiguous even when coercion of another value fails.
  const walkedAsks = (name: "help" | "version"): boolean =>
    walked.occurrences.some(
      (occurrence) => occurrence.key === name && occurrence.value === true,
    );
  const walkedHelp = walkedAsks("help");
  const walkedVersion = walkedAsks("version");

  let values: Record<string, unknown>;
  try {
    values = resolveOccurrences(walked.occurrences, walked.node.messages);
  } catch (error) {
    if (!wantsHelp && !wantsVersion && !walkedHelp && !walkedVersion) throw error;
    values = {};
  }

  // `--help` and `--version` must win over a missing argument.
  const help =
    values.help === true || walked.helpPath !== undefined || wantsHelp || walkedHelp;
  const version = values.version === true || wantsVersion || walkedVersion;

  const bound = bindArguments(walked.node, values, walked.positionals, {
    skipValidation: help || version,
    env,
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
    deprecations: help || version ? [] : deprecationWarnings(walked),
  };
};
