/** Helpers shared by more than one shell renderer. */

import type { CompletionTree } from "../model.ts";

/** A shell-safe function name for the CLI. */
export const functionName = (name: string): string => `_${name.replace(/[^A-Za-z0-9_]/g, "_")}`;

/** The `path:token` key bash and zsh match transitions on. */
export const caseLabel = (path: readonly string[], token: string): string =>
  `${path.length === 0 ? "" : path.join(" ")}:${token}`;

/** Option spellings that consume the following word, for one resolved level. */
export interface ValueOptionSet {
  /** Canonical command path this set is in scope at. */
  readonly path: readonly string[];
  /** Exact words taking a separate value: `--mode`, `-m`. */
  readonly exact: readonly string[];
  /** Every value-taking short character, for matching a bundle's last char. */
  readonly shortChars: string;
}

/**
 * Value-taking options grouped by the level whose path walk is at that path.
 *
 * The generated path walk has to skip an option's value, otherwise a value that
 * happens to equal a subcommand name (`--env prod` where `prod` is a command)
 * descends into that command and offers the wrong level.
 */
export const valueOptionsByPath = (tree: CompletionTree): readonly ValueOptionSet[] =>
  tree.levels.flatMap((level) => {
    const taking = level.options.filter((option) => option.takesValue);
    if (taking.length === 0) return [];

    const exact = taking.flatMap((option) => [
      option.name,
      ...(option.short === undefined ? [] : [`-${option.short}`]),
    ]);
    const shortChars = taking
      .map((option) => option.short)
      .filter((short): short is string => short !== undefined)
      .join("");

    return [{ path: level.path, exact, shortChars }];
  });
