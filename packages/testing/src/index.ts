/**
 * Helpers for testing a CLI without touching the process.
 *
 * `captureIO` comes from core; `runCommand` wraps it around `cli.run`, and
 * `helpSnapshot` returns the same text `--help` would print.
 */

import { PassThrough } from "node:stream";
import { captureIO } from "@buicl/core/internal";
import type { CapturedIO } from "@buicl/core/internal";
import type { Cli, IO } from "@buicl/core";

export { type CapturedIO, captureIO } from "@buicl/core/internal";

/** What one `cli.run` invocation produced. */
export interface RunResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
  /** The capturing IO, for further inspection or reuse. */
  readonly io: CapturedIO;
}

export interface RunCommandOptions {
  /** IO fields to replace; everything else is captured or deterministic. */
  readonly io?: Partial<IO>;
  /** Shorthand for `io.env`; wins when both are given. */
  readonly env?: Readonly<Record<string, string | undefined>>;
}

/** Streams for driving a prompt from a string, plus its collected output. */
export interface PromptStreams {
  readonly input: PassThrough;
  readonly output: PassThrough;
  /** Everything written to the output so far. */
  written(): string;
}

/**
 * Build prompt streams from text.
 *
 * The text is written but the input is left open, so the prompt sees a live
 * stream; call `input.end()` when the prompt should also see end of input.
 *
 * @param input - Text to feed the prompt.
 */
export const promptStreams = (input = ""): PromptStreams => {
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  let written = "";
  stdout.on("data", (chunk: Buffer) => {
    written += chunk.toString();
  });
  if (input !== "") stdin.write(input);
  return { input: stdin, output: stdout, written: () => written };
};

/**
 * Run a CLI with captured output.
 *
 * @param cli - The CLI to run.
 * @param argv - Arguments, without the runtime and script name.
 * @param options - IO overrides.
 */
export const runCommand = async (
  cli: Cli,
  argv: readonly string[] = [],
  options: RunCommandOptions = {},
): Promise<RunResult> => {
  const capture = captureIO({
    ...options.io,
    ...(options.env === undefined ? {} : { env: options.env }),
  });
  const code = await cli.run(argv, { io: capture.io });
  return { code, stdout: capture.stdout(), stderr: capture.stderr(), io: capture };
};

/**
 * Render a help page for assertions.
 *
 * @param cli - The CLI to describe.
 * @param path - Command path; empty for the root.
 * @param color - Force ANSI styling; off by default so snapshots stay stable.
 */
export const helpSnapshot = (
  cli: Cli,
  path: readonly string[] = [],
  color = false,
): string => cli.help(path, { color });
