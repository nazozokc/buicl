/** `defineCli`, `createCli` and the process-aware entry point. */

import { withGlobals } from "./command.ts";
import type { CompiledCli, CompiledConfig, CompiledNode } from "./compile.ts";
import { compileCli } from "./compile.ts";
import { renderHelp } from "./help.ts";
import type { PluginCliInfo, PluginCommandInfo } from "./plugin.ts";
import { applyPlugins } from "./plugin.ts";
import type { RunExtensions } from "./run.ts";
import { runCli } from "./run.ts";
import { createPainter } from "./style.ts";
import type { Args, Cli, CliConfig, CommandMap, ManpageOptions, Shell } from "./types.ts";

/**
 * Renderers a CLI definition can attach beyond the core help/run surface.
 *
 * `@buicl/full` passes completion and manpage here; `@buicl/mini` leaves them
 * out, so the resulting `Cli` only carries what was wired in.
 */
export interface CliExtensions extends RunExtensions {
  readonly manpage?: (compiled: CompiledCli, options: ManpageOptions) => string;
  /** Per-plugin settings, keyed by plugin name. */
  readonly pluginSettings?: Readonly<Record<string, unknown>>;
}

/** Options for `defineCli`. */
export interface DefineOptions {
  /** Per-plugin settings, keyed by plugin name. */
  readonly pluginSettings?: Readonly<Record<string, unknown>>;
}

/** Project the compiled tree into the shape plugins may inspect. */
const pluginCliInfo = (compiled: CompiledCli): PluginCliInfo => {
  const commands: PluginCommandInfo[] = [];
  const walk = (node: CompiledNode, path: readonly string[]): void => {
    commands.push({
      path,
      ...(node.description === undefined ? {} : { description: node.description }),
      aliases: node.names.slice(1),
      hidden: node.hidden,
      ...(node.deprecated === undefined ? {} : { deprecated: node.deprecated }),
      examples: node.examples,
      hasRun: node.run !== undefined,
      args: node.args,
    });
    for (const child of node.childList) walk(child, [...path, child.key]);
  };
  walk(compiled, []);

  return {
    name: compiled.name,
    ...(compiled.version === undefined ? {} : { version: compiled.version }),
    ...(compiled.description === undefined ? {} : { description: compiled.description }),
    globals: compiled.globalArgs,
    commands,
    footer: compiled.footer,
    ...(compiled.defaultCommand === undefined
      ? {}
      : { defaultCommand: compiled.defaultCommand }),
    examples: compiled.examples,
  };
};

/**
 * Validate a declaration and turn it into a runnable CLI with optional
 * renderers attached.
 *
 * Definition mistakes — reserved names, duplicate short flags, a repeated
 * positional that is not last, a plugin global colliding with another table —
 * throw here, at import time.
 *
 * @param config - The CLI declaration.
 * @param extensions - Renderers and plugin settings to attach; omitted by `defineCli`.
 */
export const createCli = <const G extends Args = Args>(
  config: CliConfig<G>,
  extensions: CliExtensions = {},
): Cli => {
  const state = applyPlugins(config, extensions.pluginSettings ?? {});
  const merged = state.config;
  const commands: CommandMap | undefined =
    typeof merged.commands === "function"
      ? merged.commands(withGlobals((merged.globals ?? {}) as G))
      : merged.commands;
  // Plugin commands are defaults: a command the declaration names wins.
  const allCommands: CommandMap = { ...state.commands, ...commands };

  const compiled = compileCli({
    ...merged,
    commands: allCommands,
  } as CompiledConfig<G>);

  if (state.validate.length > 0) {
    const info = pluginCliInfo(compiled);
    for (const validate of state.validate) validate(info);
  }

  const completion = extensions.completion;
  const pluginManpage = state.manpage;
  const manpage =
    pluginManpage === undefined
      ? extensions.manpage
      : (current: CompiledCli, options: ManpageOptions) =>
        pluginManpage(pluginCliInfo(current), options);

  const parseHooks = state.parseHooks;
  const runExtensions: RunExtensions = {
    ...(completion === undefined ? {} : { completion }),
    ...(manpage === undefined ? {} : { manpage }),
    ...(parseHooks.beforeParse === undefined && parseHooks.afterParse === undefined
      ? {}
      : { parseHooks }),
  };

  return {
    name: config.name,
    ...(config.version === undefined ? {} : { version: config.version }),
    ...(config.description === undefined ? {} : { description: config.description }),
    plugins: state.plugins,
    run: (argv?: readonly string[], options = {}) =>
      runCli(compiled, argv ?? process.argv.slice(2), options, runExtensions),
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
 * @param options - Plugin settings and other definition-time options.
 */
export const defineCli = <const G extends Args = Record<never, never>>(
  config: CliConfig<G>,
  options: DefineOptions = {},
): Cli => createCli(config, options);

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
