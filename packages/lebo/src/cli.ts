/** `defineCli` and the process-aware entry point. */

import { compileCli } from "./compile.ts";
import { renderCompletion } from "./completion.ts";
import { renderHelp } from "./help.ts";
import { renderManpage } from "./manpage.ts";
import { runCli } from "./run.ts";
import { createPainter } from "./style.ts";
import type { Args, Cli, CliConfig } from "./types.ts";

/**
 * Validate a declaration and turn it into a runnable CLI.
 *
 * Definition mistakes — reserved names, duplicate short flags, a repeated
 * positional that is not last — throw here, at import time.
 *
 * @param config - The CLI declaration.
 */
export const defineCli = <const G extends Args = Args>(config: CliConfig<G>): Cli => {
  const compiled = compileCli(config);

  return {
    name: config.name,
    ...(config.version === undefined ? {} : { version: config.version }),
    ...(config.description === undefined ? {} : { description: config.description }),
    run: (argv?: readonly string[], options = {}) =>
      runCli(compiled, argv ?? process.argv.slice(2), options),
    help: (path: readonly string[] = [], options = {}) =>
      renderHelp(compiled, path, createPainter(options.color === true)),
    completion: (shell) => renderCompletion(compiled, shell),
    manpage: (options = {}) => renderManpage(compiled, options),
  };
};

/**
 * Run a CLI and apply its exit code to the process.
 *
 * The code is assigned to `process.exitCode` rather than `process.exit` so
 * buffered output still flushes.
 *
 * @param cli - The CLI to run.
 * @param argv - Arguments; defaults to `process.argv.slice(2)`.
 */
export const main = async (
  cli: Cli,
  argv: readonly string[] = process.argv.slice(2),
): Promise<void> => {
  process.exitCode = await cli.run(argv);
};
