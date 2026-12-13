/**
 * Helpers for testing a CLI without touching the process.
 *
 * `captureIO` comes from core; `runCommand` wraps it around `cli.run`, and
 * `helpSnapshot` returns the same text `--help` would print.
 */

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
}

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
  const capture = captureIO(options.io);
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
