/**
 * Manpage rendering: one roff page describing the whole command tree.
 *
 * Like help, this is a pure string builder. Global options are listed once at
 * the root; each command section shows only the options that command declares.
 */

import type { CompiledCli, CompiledNode, PositionalEntry } from "./compile.ts";
import type { Args, ManpageOptions, OptionArg } from "./types.ts";
import { kebab } from "./util.ts";

/** Manual section used when the caller does not choose one. */
const DEFAULT_SECTION = 1;

const quote = (text: string): string =>
  `"${text
    .replace(/[\r\n]+/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/"/g, "\\(dq")}"`;

/** Escape text for roff: backslashes, line-leading control characters, hyphens. */
const escapeText = (text: string): string =>
  text
    .replace(/\\/g, "\\e")
    .replace(/(^|\n)([.'])/g, "$1\\&$2")
    .replace(/-/g, "\\-");

const bold = (text: string): string => `\\fB${text}\\fP`;

const italic = (text: string): string => `\\fI${text}\\fP`;

/** Escape a literal flag such as `--dry-run`. */
const flag = (text: string): string => text.replace(/-/g, "\\-");

const optionLabel = (key: string, spec: OptionArg): string => {
  const short = spec.short === undefined ? "" : `${flag(`-${spec.short}`)}, `;
  const long = flag(`--${kebab(key)}`);
  const value =
    spec.kind === "boolean"
      ? ""
      : spec.multiple === true
        ? ` ${italic("<value>")}...`
        : ` ${italic("<value>")}`;
  return `${bold(`${short}${long}`)}${value}`;
};

const positionalLabel = (entry: PositionalEntry): string => {
  const suffix = entry.spec.multiple === true ? "..." : "";
  return italic(`<${entry.key}>${suffix}`);
};

const positionalOptional = (entry: PositionalEntry): boolean =>
  entry.spec.multiple === true
    ? entry.spec.required !== true
    : entry.spec.required === false || entry.spec.default !== undefined;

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

const visibleChildren = (node: CompiledNode, includeHidden: boolean): CompiledNode[] =>
  node.childList.filter((child) => includeHidden || !child.hidden);

const optionEntries = (args: Args): (readonly [string, OptionArg])[] => {
  const entries: (readonly [string, OptionArg])[] = [];
  for (const [key, spec] of Object.entries(args)) {
    if (spec.kind !== "positional") entries.push([key, spec]);
  }
  return entries;
};

const renderOptions = (entries: readonly (readonly [string, OptionArg])[]): string[] => {
  const lines: string[] = [];
  for (const [key, spec] of entries) {
    lines.push(".TP", optionLabel(key, spec));
    lines.push(spec.description === undefined ? "\\&" : escapeText(spec.description));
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
    lines.push(child.description === undefined ? "\\&" : escapeText(child.description));
  }

  return lines;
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

  if (node.positionals.length > 0) {
    lines.push(".PP", bold("ARGUMENTS"));
    for (const entry of node.positionals) {
      lines.push(".TP", positionalLabel(entry));
      lines.push(entry.spec.description === undefined ? "\\&" : escapeText(entry.spec.description));
    }
  }

  const options = renderOptions(optionEntries(node.ownArgs));
  if (options.length > 0) lines.push(".PP", bold("OPTIONS"), ...options);

  if (node.examples.length > 0) {
    lines.push(".PP", bold("EXAMPLES"));
    for (const [invocation, description] of node.examples) {
      lines.push(".TP", bold(flag(invocation)));
      lines.push(description === "" ? "\\&" : escapeText(description));
    }
  }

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
    commands.push(".TP", bold("help"), "show help for a command");
  }
  lines.push(...commands);

  const optionLines = renderOptions(optionEntries(cli.args));
  if (optionLines.length > 0) lines.push(".SH OPTIONS", ...optionLines);

  for (const child of children) {
    appendCommand(lines, cli, child, [child.key], includeHidden);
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
