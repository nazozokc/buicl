/** Small helpers shared by the parser, the help renderer and the CLI builder. */

import type { Arg, Args, OptionArg, PositionalArg } from "./types.ts";

/** `dryRun` → `dry-run`: the flag spelling of a spec key. */
export const kebab = (name: string): string =>
  name.replace(/[A-Z]/g, (character) => `-${character.toLowerCase()}`);

/** Narrow a spec to a positional one. */
export const isPositional = (spec: Arg): spec is PositionalArg => spec.kind === "positional";

/** Narrow a spec to an option one. */
export const isOption = (spec: Arg): spec is OptionArg => spec.kind !== "positional";

/** True when an option may repeat. Booleans and counters never do. */
export const isRepeated = (spec: OptionArg): boolean =>
  spec.kind !== "boolean" && spec.kind !== "count" && spec.multiple === true;

/** True when an option takes no value: booleans and counters. */
export const isSwitch = (spec: OptionArg): boolean =>
  spec.kind === "boolean" || spec.kind === "count";

/** Environment variable names an option falls back to, in order. */
export const envNames = (spec: OptionArg): readonly string[] =>
  spec.env === undefined ? [] : typeof spec.env === "string" ? [spec.env] : spec.env;

/** `--flag` or `-f, --flag`, the label used in help listings. */
export const flagLabel = (key: string, spec: OptionArg): string => {
  const long = `--${kebab(key)}`;
  const base = spec.short === undefined ? long : `-${spec.short}, ${long}`;
  if (spec.kind === "custom") return `${base} <${spec.placeholder ?? "value"}>`;
  return base;
};

/**
 * Reject positionals in an argument table that is inherited by other commands.
 *
 * A positional would have to be filled by every command, which has no meaning
 * once subcommands own their own argument lists.
 */
export const assertNoPositionals = (args: Args, label: string): void => {
  for (const [key, spec] of Object.entries(args)) {
    if (spec.kind === "positional") {
      throw new Error(`buicl: ${label} argument '${key}' cannot be positional`);
    }
  }
};

/** Reject positionals in a CLI-wide argument table. */
export const assertNoPositionalGlobals = (args: Args): void => {
  assertNoPositionals(args, "global");
};

/**
 * Flatten and strip text that came from outside (argv, a config file, an API
 * response) before it reaches a terminal.
 *
 * Newlines become spaces so a crafted value cannot forge extra log lines, and a
 * bare carriage return cannot overwrite the line that is already there.
 */
export const sanitize = (text: string): string =>
  text
    .replace(/[\r\n]+/g, " ")
    // C0 and C1 controls, plus DEL. C1 covers the 8-bit forms of CSI (`\u009b`),
    // OSC (`\u009d`) and friends, which some terminals still honour.
    // eslint-disable-next-line no-control-regex -- stripping them is the point
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, "");

/**
 * True when a token can be consumed as an option value: anything that does not
 * look like a flag, plus negative numbers so `--lat -33.86` keeps working.
 */
export const isValueLike = (token: string): boolean =>
  token === "-" || !token.startsWith("-") || /^-(?:\d|\.\d)/.test(token);
