/** Helpers shared by more than one shell renderer. */

/** A shell-safe function name for the CLI. */
export const functionName = (name: string): string => `_${name.replace(/[^A-Za-z0-9_]/g, "_")}`;

/** The `path:token` key bash and zsh match transitions on. */
export const caseLabel = (path: readonly string[], token: string): string =>
  `${path.length === 0 ? "" : path.join(" ")}:${token}`;
