/**
 * Read-only views over a compiled tree.
 *
 * Help, manpage and completion describe the same tree in different syntax; the
 * facts they share live here, so each renderer only formats.
 */

import type { CompiledNode } from "./compile.ts";
import type { Args, OptionArg, PositionalArg } from "./types.ts";

/** Description shown wherever the implicit `help` command is rendered. */
export const HELP_COMMAND_DESCRIPTION = "show help for a command";

/**
 * True when a positional may be omitted.
 *
 * A repeated positional is optional unless it is required; a single one is
 * optional when it has a default or is explicitly not required.
 */
export const isOptionalPositional = (spec: PositionalArg): boolean =>
  spec.multiple === true
    ? spec.required !== true
    : spec.required === false || spec.default !== undefined;

/** Children in declaration order, optionally including hidden ones. */
export const visibleChildren = (
  node: CompiledNode,
  includeHidden = false,
): readonly CompiledNode[] => node.childList.filter((child) => includeHidden || !child.hidden);

/** Options in an argument table, in declaration order; positionals are dropped. */
export const optionEntries = (args: Args): readonly (readonly [string, OptionArg])[] => {
  const entries: (readonly [string, OptionArg])[] = [];
  for (const [key, spec] of Object.entries(args)) {
    if (spec.kind !== "positional") entries.push([key, spec]);
  }
  return entries;
};

/** True when `help <command>` is accepted even though no such child exists. */
export const hasImplicitHelp = (node: CompiledNode): boolean =>
  node.children.size > 0 && !node.children.has("help");
