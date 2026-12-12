/**
 * A capturing `IO` for tests.
 *
 * `run` never touches `process` when it is given an `IO`, so a test needs no
 * mocking framework: hand it this and read back what was written.
 */

import { createIO } from "./io.ts";
import type { IO } from "./types.ts";

/** A captured stream pair plus the `IO` that fills it. */
export interface CapturedIO {
  readonly io: IO;
  /** Everything written to standard output so far. */
  stdout(): string;
  /** Everything written to standard error so far. */
  stderr(): string;
  /** Drop what was captured, keeping the same `IO` object. */
  reset(): void;
}

/**
 * Build an `IO` that records instead of writing.
 *
 * @param overrides - Fields to replace; `env` is empty and colour is off by
 *   default so assertions do not depend on the machine.
 */
export const captureIO = (overrides: Partial<IO> = {}): CapturedIO => {
  let out = "";
  let err = "";

  const io = createIO({
    stdout: (text) => {
      out += text;
    },
    stderr: (text) => {
      err += text;
    },
    env: {},
    isTTY: false,
    color: false,
    ...overrides,
  });

  return {
    io,
    stdout: () => out,
    stderr: () => err,
    reset: () => {
      out = "";
      err = "";
    },
  };
};
