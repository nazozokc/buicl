/** Construction of the `IO` object, the only place that touches `process`. */

import { detectColor } from "./style.ts";
import type { IO } from "./types.ts";

/**
 * Build an `IO`, defaulting to the real process streams and replacing only the
 * fields given.
 *
 * @param overrides - Fields to replace; everything else comes from `process`.
 */
export const createIO = (overrides: Partial<IO> = {}): IO => {
  const env = overrides.env ?? process.env;
  const isTTY = overrides.isTTY ?? process.stdout.isTTY === true;
  const columns = overrides.columns ?? process.stdout.columns;

  return {
    stdout: overrides.stdout ?? ((text: string) => void process.stdout.write(text)),
    stderr: overrides.stderr ?? ((text: string) => void process.stderr.write(text)),
    env,
    isTTY,
    color: overrides.color ?? detectColor(env, isTTY),
    ...(columns === undefined ? {} : { columns }),
  };
};
