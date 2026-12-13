/** `defineCli`, `createCli` and the process-aware entry point. */

import { withGlobals } from "./command.ts";
import type { CompiledCli, CompiledConfig } from "./compile.ts";
import { compileCli } from "./compile.ts";
import { renderHelp } from "./help.ts";
import type { RunExtensions } from "./run.ts";
import { runCli } from "./run.ts";
import { createPainter } from "./style.ts";
import type { Args, Cli, CliConfig, ManpageOptions, Shell } from "./types.ts";

/**
 * Renderers a CLI definition can attach beyond the core help/run surface.
 *
 * `@buicl/full` passes completion and manpage here; `@buicl/mini` leaves them
 * out, so the resulting `Cli` only carries what was wired in.
 */
export interface CliExtensions extends RunExtensions {
  readonly manpage?: (compiled: CompiledCli, options: ManpageOptions) => string;
}

/**
 * Validate a declaration and turn it into a runnable CLI with optional
 * renderers attached.
 *
 * Definition mistakes — reserved names, duplicate short flags, a repeated
 * positional that is not last — throw here, at import time.
 *
 * @param config - The CLI declaration.
 * @param extensions - Renderers to attach; omitted by `defineCli`.
 */
export const createCli = <const G extends Args = Args>(
  config: CliConfig<G>,
  extensions: CliExtensions = {},
): Cli => {
  const commands =
    typeof config.commands === "function"
      ? config.commands(withGlobals((config.globals ?? {}) as G))
      : config.commands;
  const compiled = compileCli({
    ...config,
    ...(commands === undefined ? {} : { commands }),
  } as CompiledConfig<G>);
  const completion = extensions.completion;
  const manpage = extensions.manpage;

  return {
    name: config.name,
    ...(config.version === undefined ? {} : { version: config.version }),
    ...(config.description === undefined ? {} : { description: config.description }),
    run: (argv?: readonly string[], options = {}) =>
      runCli(compiled, argv ?? process.argv.slice(2), options, extensions),
    help: (path: readonly string[] = [], options = {}) =>
      renderHelp(compiled, path, createPainter(options.color === true), options.width),
    ...(completion === undefined
      ? {}
      : { completion: (shell: Shell) => completion(compiled, shell) }),
    ...(manpage === undefined ? {} : { manpage: (options = {}) => manpage(compiled, options) }),
  };
};

/**
 * Validate a declaration and turn it into a runnable CLI.
 *
 * This is the bare entry point: no completion or manpage rendering. Use
 * `@buicl/full` for those.
 *
 * When `commands` is a builder, it receives `command` bound to `globals`, so
 * each `run` sees the global values in its type without repeating the table.
 *
 * @param config - The CLI declaration.
 */
export const defineCli = <const G extends Args = Record<never, never>>(config: CliConfig<G>): Cli =>
  createCli(config);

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
