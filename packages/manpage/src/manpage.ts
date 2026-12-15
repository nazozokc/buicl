/**
 * Manpage rendering: one roff page describing the whole command tree.
 *
 * Like help, this is a pure string builder. Global options are listed once at
 * the root; each command section shows only the options that command declares.
 */

import type { ManpageOptions, OptionArg } from "@buicl/core";
import type { CompiledCli, CompiledNode, PositionalEntry } from "@buicl/core/internal";
import {
  hasImplicitHelp,
  isOptionalPositional,
  kebab,
  optionEntries,
  visibleChildren,
} from "@buicl/core/internal";
import { bold, escapeText, flag, italic, quote } from "./roff.ts";

/** Manual section used when the caller does not choose one. */
const DEFAULT_SECTION = 1;

const optionLabel = (key: string, spec: OptionArg): string => {
  const short = spec.short === undefined ? "" : `${flag(`-${spec.short}`)}, `;
  const long = flag(`--${kebab(key)}`);
  // A custom type knows what it parses: help already prints its placeholder.
  const placeholder = spec.kind === "custom" ? (spec.placeholder ?? "value") : "value";
  const label = italic(`<${placeholder}>`);
  const value =
    spec.kind === "boolean" || spec.kind === "count"
      ? ""
      : spec.multiple === true
        ? ` ${label}...`
        : ` ${label}`;
  return `${bold(`${short}${long}`)}${value}`;
};

const positionalLabel = (entry: PositionalEntry): string => {
  const suffix = entry.spec.multiple === true ? "..." : "";
  return italic(`<${entry.key}>${suffix}`);
};

const positionalOptional = (entry: PositionalEntry): boolean => isOptionalPositional(entry.spec);

const synopsis = (
  cli: CompiledCli,
  node: CompiledNode,
  path: readonly string[],
  includeHidden: boolean,
): string => {
  const parts: string[] = [bold(flag([cli.name, ...path].join(" ")))];

  if (visibleChildren(node, includeHidden).length > 0) parts.push(`[${italic("command")}]`);

  for (const entry of node.positionals) {
    const label = positionalLabel(entry);
    parts.push(positionalOptional(entry) ? `[${label}]` : label);
  }

  parts.push(`[${italic("options")}]`);
  return parts.join(" ");
};

const renderOptions = (entries: readonly (readonly [string, OptionArg])[]): string[] => {
  const lines: string[] = [];
  for (const [key, spec] of entries) {
    lines.push(".TP", optionLabel(key, spec));
    const notes: string[] = [];
    if (spec.deprecated !== undefined && spec.deprecated !== false) notes.push("(deprecated)");
    if (spec.kind === "boolean" && spec.negatable !== false) notes.push(`[--no-${kebab(key)}]`);
    const description = [spec.description ?? "", ...notes].filter((part) => part !== "").join(" ");
    lines.push(description === "" ? "\\&" : escapeText(description));
  }
  return lines;
};

const renderExamples = (
  examples: readonly (readonly [string, string])[],
): string[] => {
  if (examples.length === 0) return [];

  const lines: string[] = [".PP", bold("EXAMPLES")];
  for (const [invocation, description] of examples) {
    // An example is free-form text: escape it like a description so a
    // backslash or a line starting with `.` cannot inject roff requests.
    lines.push(".TP", bold(escapeText(invocation)));
    lines.push(description === "" ? "\\&" : escapeText(description));
  }
  return lines;
};

const commandList = (
  title: string,
  children: readonly CompiledNode[],
  topLevel: boolean,
): string[] => {
  if (children.length === 0) return [];

  const lines: string[] = topLevel ? [`.SH ${title}`] : [".PP", bold(title)];

  for (const child of children) {
    const name = child.names[0] ?? child.key;
    const aliases = child.names.slice(1);
    const tag =
      aliases.length === 0
        ? bold(flag(name))
        : `${bold(flag(name))} (aliases: ${aliases.map(flag).join(", ")})`;
    lines.push(".TP", tag);
    const deprecated =
      child.deprecated === undefined || child.deprecated === false ? "" : " (deprecated)";
    const description = `${child.description ?? ""}${deprecated}`;
    lines.push(description === "" ? "\\&" : escapeText(description));
  }

  return lines;
};

/** Every environment variable a declaration binds, in tree order, once each. */
const environmentEntries = (
  cli: CompiledCli,
  includeHidden: boolean,
): (readonly [string, string])[] => {
  const seen = new Set<string>();
  const entries: [string, string][] = [];

  const visit = (node: CompiledNode, path: readonly string[]): void => {
    for (const [key, spec] of optionEntries(node.args)) {
      if (spec.env === undefined) continue;
      const names = typeof spec.env === "string" ? [spec.env] : spec.env;
      for (const name of names) {
        if (seen.has(name)) continue;
        seen.add(name);
        const label = [...path, `--${kebab(key)}`].join(" ");
        entries.push([
          name,
          spec.description === undefined || spec.description === ""
            ? label
            : `${spec.description} (${label})`,
        ]);
      }
    }
    for (const child of visibleChildren(node, includeHidden)) {
      visit(child, [...path, child.names[0] ?? child.key]);
    }
  };

  visit(cli, []);
  return entries;
};

const appendCommand = (
  lines: string[],
  cli: CompiledCli,
  node: CompiledNode,
  path: readonly string[],
  includeHidden: boolean,
): void => {
  lines.push(`.SS ${quote(path.join(" "))}`, synopsis(cli, node, path, includeHidden));

  if (node.description !== undefined) lines.push(".PP", escapeText(node.description));

  const children = visibleChildren(node, includeHidden);
  lines.push(...commandList("SUBCOMMANDS", children, false));
  if (hasImplicitHelp(node)) {
    if (children.length === 0) lines.push(".PP", bold("SUBCOMMANDS"));
    lines.push(".TP", bold("help"), node.messages.helpCommand);
  }

  if (node.positionals.length > 0) {
    lines.push(".PP", bold("ARGUMENTS"));
    for (const entry of node.positionals) {
      lines.push(".TP", positionalLabel(entry));
      lines.push(entry.spec.description === undefined ? "\\&" : escapeText(entry.spec.description));
    }
  }

  const options = renderOptions(optionEntries(node.ownArgs));
  if (options.length > 0) lines.push(".PP", bold("OPTIONS"), ...options);

  lines.push(...renderExamples(node.examples));

  for (const child of children)
    appendCommand(lines, cli, child, [...path, child.key], includeHidden);
};

/**
 * Render one roff manpage for the whole CLI.
 *
 * @param cli - The compiled CLI.
 * @param options - Header fields and whether hidden commands are included.
 */
export const renderManpage = (cli: CompiledCli, options: ManpageOptions = {}): string => {
  const section = options.section ?? DEFAULT_SECTION;
  if (!Number.isInteger(section) || section < 1) {
    throw new RangeError(`manpage section must be a positive integer (got ${section})`);
  }

  const includeHidden = options.includeHidden === true;
  const date = options.date ?? "";
  const source =
    options.source ?? (cli.version === undefined ? cli.name : `${cli.name} ${cli.version}`);
  const manual = options.manual ?? cli.name;
  const lines: string[] = [];

  lines.push(
    `.TH ${quote(cli.name.toUpperCase())} ${quote(String(section))} ${quote(date)} ${quote(source)} ${quote(manual)}`,
  );

  lines.push(".SH NAME");
  lines.push(
    cli.description === undefined
      ? escapeText(cli.name)
      : `${escapeText(cli.name)} \\- ${escapeText(cli.description)}`,
  );

  lines.push(".SH SYNOPSIS", synopsis(cli, cli, [], includeHidden));

  if (cli.description !== undefined) {
    lines.push(".SH DESCRIPTION", escapeText(cli.description));
    if (Object.keys(cli.globalArgs).length > 0) {
      lines.push(".PP", "Global options apply to every command.");
    }
  } else if (Object.keys(cli.globalArgs).length > 0) {
    lines.push(".SH DESCRIPTION", "Global options apply to every command.");
  }

  const children = visibleChildren(cli, includeHidden);
  const commands = commandList("COMMANDS", children, true);
  if (commands.length > 0 && !cli.children.has("help")) {
    commands.push(".TP", bold("help"), cli.messages.helpCommand);
  }
  lines.push(...commands);

  const optionLines = renderOptions(optionEntries(cli.args));
  if (optionLines.length > 0) lines.push(".SH OPTIONS", ...optionLines);

  lines.push(...renderExamples(cli.examples));

  for (const child of children) {
    appendCommand(lines, cli, child, [child.key], includeHidden);
  }

  const environment = environmentEntries(cli, includeHidden);
  if (environment.length > 0) {
    lines.push(".SH ENVIRONMENT");
    for (const [name, description] of environment) {
      lines.push(".TP", bold(name), escapeText(description));
    }
  }

  const files = options.files ?? [];
  if (files.length > 0) {
    lines.push(".SH FILES");
    for (const [path, description] of files) {
      lines.push(".TP", bold(escapeText(path)), escapeText(description));
    }
  }

  lines.push(
    ".SH EXIT STATUS",
    ".TP",
    bold("0"),
    "Success.",
    ".TP",
    bold("1"),
    "Runtime error, or an invocation that is missing a command.",
    ".TP",
    bold("2"),
    "Usage error.",
  );

  if (cli.footer.length > 0) lines.push(".SH SEE ALSO", ...cli.footer.map(escapeText));

  lines.push("");
  return lines.join("\n");
};
