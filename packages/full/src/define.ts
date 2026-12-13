import type { Args, Cli, CliConfig } from "@buicl/core";
import { createCli } from "@buicl/core/internal";
import { renderCompletion } from "./completion/completion.ts";
import { renderManpage } from "./manpage/manpage.ts";

/** A CLI with completion and manpage rendering wired in. */
export type FullCli = Cli & Required<Pick<Cli, "completion" | "manpage">>;

/**
 * Validate a declaration and turn it into a runnable CLI.
 *
 * Unlike the core `defineCli`, the returned CLI always has `completion` and
 * `manpage` available.
 *
 * @param config - The CLI declaration.
 */
export const defineCli = <const G extends Args = Record<never, never>>(
  config: CliConfig<G>,
): FullCli =>
  createCli(config, { completion: renderCompletion, manpage: renderManpage }) as FullCli;
