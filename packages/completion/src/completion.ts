/**
 * Shell completion generation.
 *
 * The command tree is already a complete description of what can be typed, so
 * the scripts are generated from it rather than maintained by hand. The model
 * is built once in `model.ts`; each shell has its own renderer under `shell/`.
 */

import type { Shell } from "@buicl/core";
import { UsageError } from "@buicl/core";
import type { CompiledCli } from "@buicl/core/internal";
import { buildCompletionTree } from "./model.ts";
import { renderBash } from "./shell/bash.ts";
import { renderFish } from "./shell/fish.ts";
import { renderPowerShell } from "./shell/powershell.ts";
import { renderZsh } from "./shell/zsh.ts";

/** Shells with a generator. */
export const SUPPORTED_SHELLS = [
  "bash",
  "zsh",
  "fish",
  "powershell",
] as const satisfies readonly Shell[];

/**
 * Render a completion script for one shell.
 *
 * @param cli - The compiled CLI.
 * @param shell - Target shell.
 */
export const renderCompletion = (cli: CompiledCli, shell: Shell): string => {
  const tree = buildCompletionTree(cli);

  switch (shell) {
    case "bash":
      return renderBash(cli.name, tree);
    case "zsh":
      return renderZsh(cli.name, tree);
    case "fish":
      return renderFish(cli.name, tree);
    case "powershell":
      return renderPowerShell(cli.name, tree);
    default:
      throw new UsageError(
        `unsupported shell '${String(shell)}' (expected ${SUPPORTED_SHELLS.join(", ")})`,
      );
  }
};
