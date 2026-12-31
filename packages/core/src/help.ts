/**
 * Help rendering: pure string building, no I/O.
 *
 * `Cli.help()` exposes the same function, so the text shown by `--help` is the
 * text a document generator or a golden test sees.
 */

import type { CompiledCli, CompiledNode, PositionalEntry } from "./compile.ts";
import {
  hasImplicitHelp,
  isOptionalPositional,
  optionEntries,
  visibleChildren,
} from "./describe.ts";
import { UnknownCommandError } from "./errors.ts";
import type { Painter } from "./style.ts";
import { didYouMean } from "./suggest.ts";
import type { OptionArg } from "./types.ts";
import { flagLabel, kebab } from "./util.ts";
import { displayWidth, wrapText } from "./width.ts";

/** Longest label column before descriptions are pushed out. */
const MAX_LABEL_WIDTH = 30;

const BUILTIN_KEYS: ReadonlySet<string> = new Set(["help", "version"]);

const resolveNode = (root: CompiledNode, path: readonly string[]): CompiledNode => {
  let node = root;
  for (const name of path) {
    const child = node.children.get(name);
    if (child === undefined) {
      throw new UnknownCommandError(
        name,
        didYouMean(name, [...node.children.keys()]),
        node.messages,
      );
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
  width: number,
): string[] => {
  if (rows.length === 0) return [];

  const widths = rows.map(([label]) => displayWidth(label));
  let maxLabel = 0;
  for (const value of widths) {
    if (value > maxLabel) maxLabel = value;
  }
  const labelWidth = Math.min(MAX_LABEL_WIDTH, maxLabel);

  const body: string[] = [];
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    if (row === undefined) continue;
    const [label, description] = row;
    if (description === "") {
      body.push(`  ${label}`);
      continue;
    }

    // `padEnd` never truncates, so a label wider than the capped column starts
    // its text further right than `descriptionColumn`. Follow the label for
    // this row so its wrapped lines stay under the text they belong to.
    const column = 2 + Math.max(labelWidth, widths[index] ?? 0) + 2;

    // A label wide enough to leave no room for text puts the description on
    // its own lines instead of squeezing them into a single cell.
    if (width - column < 10) {
      body.push(`  ${label}`);
      for (const line of wrapText(description, Math.max(1, width - 4))) {
        body.push(`    ${line}`);
      }
      continue;
    }

    const lines = wrapText(description, Math.max(1, width - column));
    const labelGap = Math.max(0, labelWidth - (widths[index] ?? 0));
    body.push(`  ${label}${" ".repeat(labelGap)}  ${lines[0] ?? ""}`);
    if (lines.length > 1) {
      const indent = " ".repeat(column);
      for (let line = 1; line < lines.length; line++) {
        body.push(`${indent}${lines[line] ?? ""}`);
      }
    }
  }

  return ["", painter.bold(`${title}:`), ...body];
};

const optionRows = (node: CompiledNode): (readonly [string, string])[] => {
  const rows: (readonly [string, string])[] = [];

  for (const [key, spec] of optionEntries(node.args)) {
    if (BUILTIN_KEYS.has(key) || spec.hidden === true || node.inheritedArgs[key] !== undefined) {
      continue;
    }
    rows.push([flagLabel(key, spec), describeOption(key, spec)]);
  }

  for (const key of BUILTIN_KEYS) {
    const spec = node.args[key];
    if (spec === undefined || spec.kind === "positional") continue;
    rows.push([flagLabel(key, spec), describeOption(key, spec)]);
  }

  return rows;
};

/** A default value as one short phrase: strings bare, everything else compact. */
const formatDefault = (value: unknown): string => {
  // A control character would break the help layout, so quote such strings.
  if (typeof value === "string") {
    return value === "" || /\p{Cc}/u.test(value) ? JSON.stringify(value) : value;
  }
  if (Array.isArray(value)) return value.map(formatDefault).join(", ");
  if (value !== null && typeof value === "object") return JSON.stringify(value);
  return String(value);
};

/** Description plus every marker help shows inline for an option. */
const describeOption = (key: string, spec: OptionArg): string => {
  const parts: string[] = [];
  if (spec.description !== undefined && spec.description !== "") parts.push(spec.description);
  if (spec.env !== undefined) {
    const names = typeof spec.env === "string" ? [spec.env] : spec.env;
    parts.push(`[env: ${names.join(", ")}]`);
  }
  if (spec.kind === "string" && spec.choices !== undefined) {
    parts.push(`[choices: ${spec.choices.join(", ")}]`);
  }
  if (spec.default !== undefined) parts.push(`[default: ${formatDefault(spec.default)}]`);
  if ("required" in spec && spec.required === true) parts.push("(required)");
  if (spec.kind === "boolean" && spec.negatable !== false) parts.push(`[--no-${kebab(key)}]`);
  if (spec.deprecated !== undefined && spec.deprecated !== false) parts.push("(deprecated)");
  return parts.join(" ");
};

/** Description plus the alias and deprecation markers for a command listing. */
const describeCommand = (child: CompiledNode): string => {
  const base = child.description ?? "";
  const notes: string[] = [];
  if (child.names.length > 1) notes.push(`(aliases: ${child.names.slice(1).join(", ")})`);
  if (child.deprecated !== undefined && child.deprecated !== false) notes.push("(deprecated)");
  if (notes.length === 0) return base;
  return base === "" ? notes.join(" ") : `${base} ${notes.join(" ")}`;
};

/**
 * Render the help for a command path.
 *
 * @param cli - The compiled CLI.
 * @param path - Command path; empty for the root.
 * @param painter - Styling palette.
 * @param width - Wrap width in cells; defaults to 80.
 */
export const renderHelp = (
  cli: CompiledCli,
  path: readonly string[],
  painter: Painter,
  width = 80,
): string => {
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
    lines.push("", ...wrapText(node.description, width));
  }

  const usageParts = [invocation];
  if (hasChildren) usageParts.push("<command>");
  usageParts.push(...node.positionals.map(positionalSymbol));
  usageParts.push("[options]");
  lines.push("", painter.bold(`${cli.messages.usage}:`), `  ${usageParts.join(" ")}`);

  lines.push(
    ...renderSection(
      cli.messages.commands,
      [
        ...visible.map((child) => [child.names[0] ?? child.key, describeCommand(child)] as const),
        ...(hasChildren && hasImplicitHelp(node)
          ? [["help", cli.messages.helpCommand] as const]
          : []),
      ],
      painter,
      width,
    ),
  );

  lines.push(
    ...renderSection(
      cli.messages.arguments,
      node.positionals
        .filter((entry) => entry.spec.hidden !== true)
        .map((entry) => [entry.key, entry.spec.description ?? ""] as const),
      painter,
      width,
    ),
  );

  lines.push(...renderSection(cli.messages.options, optionRows(node), painter, width));

  lines.push(
    ...renderSection(
      cli.messages.inheritedOptions,
      optionEntries(node.inheritedArgs)
        .filter(([, spec]) => spec.hidden !== true)
        .map(([key, spec]) => [flagLabel(key, spec), describeOption(key, spec)] as const),
      painter,
      width,
    ),
  );

  lines.push(...renderSection(cli.messages.examples, node.examples, painter, width));

  if (path.length === 0 && cli.footer.length > 0) {
    lines.push("", ...cli.footer);
  }

  if (hasChildren) {
    lines.push(
      "",
      ...wrapText(cli.messages.helpHint(cli.name), width),
    );
  }

  return lines.join("\n");
};
