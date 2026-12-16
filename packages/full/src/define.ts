import { SUPPORTED_SHELLS, renderCompletion } from "@buicl/completion";
import { arg, command } from "@buicl/core";
import type { Args, Cli, CliConfig, CommandMap, DefineOptions, Shell } from "@buicl/core";
import { createCli } from "@buicl/core/internal";
import { renderManpage } from "@buicl/manpage";

/** A CLI with completion and manpage rendering wired in. */
export type FullCli = Cli & Required<Pick<Cli, "completion" | "manpage">>;

/**
 * Hidden commands that expose the renderers at runtime.
 *
 * They are ordinary commands, so they appear in completion and can be replaced
 * by declaring one with the same name.
 */
const builtinCommands = (): CommandMap => ({
  completion: command({
    hidden: true,
    description: "print a shell completion script",
    args: { shell: arg.positional({ choices: [...SUPPORTED_SHELLS] }) },
    run: ({ values, completion, io }) => {
      if (completion === undefined) return 1;
      io.stdout(completion(values.shell as Shell));
    },
  }),
  manpage: command({
    hidden: true,
    description: "print the manpage",
    run: ({ manpage, io }) => {
      if (manpage === undefined) return 1;
      io.stdout(manpage());
    },
  }),
});

/**
 * Validate a declaration and turn it into a runnable CLI.
 *
 * Unlike the core `defineCli`, the returned CLI always has `completion` and
 * `manpage` available, and hidden `completion` / `manpage` commands are added
 * unless the declaration already defines them.
 *
 * @param config - The CLI declaration.
 * @param options - Plugin settings and other definition-time options.
 */
export const defineCli = <const G extends Args = Record<never, never>>(
  config: CliConfig<G>,
  options: DefineOptions = {},
): FullCli => {
  const user = config.commands;
  const commands: CliConfig<G>["commands"] =
    typeof user === "function"
      ? (cmd) => ({ ...builtinCommands(), ...user(cmd) })
      : { ...builtinCommands(), ...user };

  return createCli(
    { ...config, commands },
    { completion: renderCompletion, manpage: renderManpage, ...options },
  ) as FullCli;
};
