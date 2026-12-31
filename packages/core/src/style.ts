/** ANSI styling, gated by one boolean so output stays clean when piped. */

/** Minimal SGR wrapper factory. */
const sgr =
  (code: number) =>
    (text: string): string =>
      `\u001b[${code}m${text}\u001b[0m`;

/** Styling functions bound to an on/off switch. */
export interface Painter {
  readonly enabled: boolean;
  readonly bold: (text: string) => string;
  readonly dim: (text: string) => string;
  readonly italic: (text: string) => string;
  readonly red: (text: string) => string;
  readonly green: (text: string) => string;
  readonly yellow: (text: string) => string;
  readonly cyan: (text: string) => string;
}

const identity = (text: string): string => text;

/** Shared palette for plain output, so `help`/`run` don't allocate closures per call. */
const PLAIN_PAINTER: Painter = Object.freeze({
  enabled: false,
  bold: identity,
  dim: identity,
  italic: identity,
  red: identity,
  green: identity,
  yellow: identity,
  cyan: identity,
});

/**
 * Build a palette. With `enabled: false` every function is the identity, so
 * the same rendering code serves terminals and pipes.
 *
 * @param enabled - Whether to emit escape sequences.
 */
export const createPainter = (enabled: boolean): Painter => {
  if (!enabled) return PLAIN_PAINTER;

  const wrap = (code: number) => sgr(code);

  return {
    enabled: true,
    bold: wrap(1),
    dim: wrap(2),
    italic: wrap(3),
    red: wrap(31),
    green: wrap(32),
    yellow: wrap(33),
    cyan: wrap(36),
  };
};

/**
 * Decide whether colour is wanted: `FORCE_COLOR` wins, then `NO_COLOR`,
 * then `TERM=dumb`, then whether stdout is a terminal.
 *
 * @param env - Environment variables.
 * @param isTTY - Whether standard output is a terminal.
 */
export const detectColor = (
  env: Readonly<Record<string, string | undefined>>,
  isTTY: boolean,
): boolean => {
  const force = env.FORCE_COLOR;
  // `FORCE_COLOR` wins outright: any value but `0` enables, `0` disables.
  if (force !== undefined && force !== "") return force !== "0";

  const noColor = env.NO_COLOR;
  if (noColor !== undefined && noColor !== "") return false;

  if (env.TERM === "dumb") return false;
  return isTTY;
};
