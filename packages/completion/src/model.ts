/**
 * The completion model: the command tree flattened into levels and edges.
 *
 * This is the schema-dependent half of completion generation. Shell renderers
 * only format what is built here, so a new shell never has to re-walk the tree.
 */

import type { CompiledCli, CompiledNode } from "@buicl/core/internal";
import { hasImplicitHelp, kebab, optionEntries } from "@buicl/core/internal";

/** One option as a shell should offer it. */
export interface CompletionOption {
  readonly name: string;
  readonly short: string | undefined;
  readonly description: string;
  readonly takesValue: boolean;
  readonly choices: readonly string[];
}

/** One subcommand as a shell should offer it. */
export interface CompletionCommand {
  /** Canonical name or alias, as typed. */
  readonly token: string;
  readonly description: string;
}

/** One level of the tree, flattened for rendering. */
export interface CompletionLevel {
  readonly path: readonly string[];
  /** Canonical name followed by aliases, for shells that match any of them. */
  readonly names: readonly string[];
  readonly commands: readonly CompletionCommand[];
  readonly options: readonly CompletionOption[];
}

/** A parent-path → token → canonical-path transition. */
export interface CompletionEdge {
  readonly from: readonly string[];
  readonly token: string;
  readonly to: readonly string[];
}

/** Everything a renderer needs: no renderer touches the compiled tree. */
export interface CompletionTree {
  readonly levels: readonly CompletionLevel[];
  readonly edges: readonly CompletionEdge[];
  readonly hasPositionals: boolean;
  /** Whether the CLI declared a dynamic completion provider. */
  readonly hasDynamic: boolean;
}

const completionOptions = (node: CompiledNode): CompletionOption[] => {
  const options: CompletionOption[] = [];

  for (const [key, spec] of optionEntries(node.args)) {
    if (spec.hidden === true) continue;
    options.push({
      name: `--${kebab(key)}`,
      short: spec.short,
      description: spec.description ?? "",
      takesValue: spec.kind !== "boolean" && spec.kind !== "count",
      choices: spec.kind === "string" && spec.choices !== undefined ? spec.choices : [],
    });

    if (spec.kind === "boolean" && spec.negatable !== false) {
      options.push({
        name: `--no-${kebab(key)}`,
        short: undefined,
        description: `negate --${kebab(key)}`,
        takesValue: false,
        choices: [],
      });
    }
  }

  return options;
};

const walk = (
  node: CompiledNode,
  path: readonly string[],
  levels: CompletionLevel[],
  edges: CompletionEdge[],
): boolean => {
  let hasPositionals = node.positionals.length > 0;

  levels.push({
    path,
    names: node.names,
    commands: [
      // Hidden commands stay runnable (their level is still built below) but
      // are not offered, matching help and the manpage.
      ...node.childList
        .filter((child) => !child.hidden)
        .flatMap((child) =>
          child.names.map((token) => ({ token, description: child.description ?? "" })),
        ),
      // `help <command>` is a routing shortcut rather than a tree node, so it is
      // added by hand; the walk accepts it at every group.
      ...(hasImplicitHelp(node) ? [{ token: "help", description: node.messages.helpCommand }] : []),
    ],
    options: completionOptions(node),
  });

  for (const child of node.childList) {
    const to = [...path, child.key];
    for (const token of child.names) edges.push({ from: path, token, to });
    if (walk(child, to, levels, edges)) hasPositionals = true;
  }

  return hasPositionals;
};

/** Flatten the compiled CLI into the renderer-facing model. */
export const buildCompletionTree = (cli: CompiledCli): CompletionTree => {
  const levels: CompletionLevel[] = [];
  const edges: CompletionEdge[] = [];
  const hasPositionals = walk(cli, [], levels, edges);

  return { levels, edges, hasPositionals, hasDynamic: cli.complete !== undefined };
};
