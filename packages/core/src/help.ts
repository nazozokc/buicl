/**
 * Help rendering: pure string building, no I/O.
 *
 * `Cli.help()` exposes the same function, so the text shown by `--help` is the
 * text a document generator or a golden test sees.
 */

import type { CompiledCli, CompiledNode, PositionalEntry } from "./compile.ts";
import {
  HELP_COMMAND_DESCRIPTION,
  hasImplicitHelp,
  isOptionalPositional,
  optionEntries,
  visibleChildren,
} from "./describe.ts";
import { UnknownCommandError } from "./errors.ts";
import type { Painter } from "./style.ts";
import { didYouMean } from "./suggest.ts";
import { flagLabel } from "./util.ts";
import { displayWidth, padEnd } from "./width.ts";

/** Longest label column before descriptions are pushed out. */
const MAX_LABEL_WIDTH = 30;

const BUILTIN_KEYS: ReadonlySet<string> = new Set(["help", "version"]);

const resolveNode = (root: CompiledNode, path: readonly string[]): CompiledNode => {
  let node = root;
  for (const name of path) {
    const child = node.children.get(name);
    if (child === undefined) {
      throw new UnknownCommandError(name, didYouMean(name, [...node.children.keys()]));
    }
    node = child;
  }
  return node;
};

const positionalSymbol = (entry: PositionalEntry): string => {
  const { key, spec } = entry;
  const symbol = spec.multiple === true ? `<${key}>...` : `<${key}>`;
  return isOptionalPositional(spec) ? `[${symbol}]` : symbol;
};

const renderSection = (
  title: string,
  rows: readonly (readonly [string, string])[],
  painter: Painter,
): string[] => {
  if (rows.length === 0) return [];

  const width = Math.min(MAX_LABEL_WIDTH, Math.max(...rows.map(([label]) => displayWidth(label))));

  const body = rows.map(([label, description]) =>
    description === "" ? `  ${label}` : `  ${padEnd(label, width)}  ${description}`,
  );

  return ["", painter.bold(`${title}:`), ...body];
};

const optionRows = (node: CompiledNode): (readonly [string, string])[] => {
  const rows: (readonly [string, string])[] = [];

  for (const [key, spec] of optionEntries(node.args)) {
    if (BUILTIN_KEYS.has(key)) continue;
    rows.push([flagLabel(key, spec), spec.description ?? ""]);
  }

  for (const key of BUILTIN_KEYS) {
    const spec = node.args[key];
    if (spec === undefined || spec.kind === "positional") continue;
    rows.push([flagLabel(key, spec), spec.description ?? ""]);
  }

  return rows;
};

/**
 * Render the help for a command path.
 *
 * @param cli - The compiled CLI.
 * @param path - Command path; empty for the root.
 * @param painter - Styling palette.
 */
export const renderHelp = (cli: CompiledCli, path: readonly string[], painter: Painter): string => {
  const node = resolveNode(cli, path);
  const invocation = [cli.name, ...path].join(" ");
  const visible = visibleChildren(node);
  const hasChildren = visible.length > 0;
  const lines: string[] = [];

  const title = path.length === 0 ? cli.name : invocation;
  const version =
    path.length === 0 && cli.version !== undefined ? ` ${painter.dim(`v${cli.version}`)}` : "";
  lines.push(`${painter.bold(title)}${version}`);

  if (node.description !== undefined) {
    lines.push("", node.description);
  }

  const usageParts = [invocation];
  if (hasChildren) usageParts.push("<command>");
  usageParts.push(...node.positionals.map(positionalSymbol));
  usageParts.push("[options]");
  lines.push("", painter.bold("USAGE:"), `  ${usageParts.join(" ")}`);

  lines.push(
    ...renderSection(
      "COMMANDS",
      [
        ...visible.map((child) => [child.names[0] ?? child.key, child.description ?? ""] as const),
        ...(hasChildren && hasImplicitHelp(node)
          ? [["help", HELP_COMMAND_DESCRIPTION] as const]
          : []),
      ],
      painter,
    ),
  );

  lines.push(
    ...renderSection(
      "ARGUMENTS",
      node.positionals.map((entry) => [entry.key, entry.spec.description ?? ""] as const),
      painter,
    ),
  );

  lines.push(...renderSection("OPTIONS", optionRows(node), painter));

  lines.push(...renderSection("EXAMPLES", node.examples, painter));

  if (path.length === 0 && cli.footer.length > 0) {
    lines.push("", ...cli.footer);
  }

  if (hasChildren) {
    lines.push("", `Run \`${cli.name} help <command>\` for a command's options.`);
  }

  return lines.join("\n");
};
