/** Built-in slash commands and slash-line resolution. */

import type { SlashCommand, SlashOutcome } from "./types.ts";

/** Render the `/help` listing as plain lines (the notice renderer wraps them). */
export const helpText = (commands: readonly SlashCommand[]): string =>
  [
    "Commands:",
    ...commands.map((command) => {
      const names = [command.name, ...(command.aliases ?? [])].map((name) => `/${name}`).join(", ");
      return `  ${names} - ${command.description}`;
    }),
  ].join("\n");

/**
 * Build the command registry: `/help`, `/clear`, `/exit` plus caller commands.
 *
 * Caller commands cannot shadow the built-in names; duplicates are ignored.
 */
export const createCommands = (extra: readonly SlashCommand[] = []): SlashCommand[] => {
  const builtinNames = new Set(["help", "clear", "exit", "quit", "q", "?"]);
  const user = extra.filter((command) => !builtinNames.has(command.name.toLowerCase()));
  const all: SlashCommand[] = [
    {
      name: "help",
      aliases: ["?"],
      description: "Show available commands",
      run: () => ({ type: "notice", text: helpText(all) }) satisfies SlashOutcome,
    },
    {
      name: "clear",
      description: "Clear the conversation",
      run: () => ({ type: "clear" }),
    },
    {
      name: "exit",
      aliases: ["quit", "q"],
      description: "Exit the chat",
      run: () => ({ type: "exit" }),
    },
    ...user,
  ];
  return all;
};

/** Result of resolving a submitted line against the command registry. */
export type SlashResolution =
  | { readonly ok: true; readonly command: SlashCommand; readonly args: string }
  | { readonly ok: false; readonly name: string };

/**
 * Parse a line as a slash command.
 *
 * @returns undefined when the line is not a slash command, a failed resolution
 *   for an unknown command name, or the matched command with its arguments.
 */
export const resolveSlash = (
  input: string,
  commands: readonly SlashCommand[],
): SlashResolution | undefined => {
  const trimmed = input.trim();
  if (!trimmed.startsWith("/")) return undefined;

  const space = trimmed.search(/\s/u);
  const rawName = space === -1 ? trimmed.slice(1) : trimmed.slice(1, space);
  const name = rawName.toLowerCase();
  const args = space === -1 ? "" : trimmed.slice(space + 1).trim();

  const command = commands.find(
    (candidate) =>
      candidate.name.toLowerCase() === name ||
      candidate.aliases?.some((alias) => alias.toLowerCase() === name) === true,
  );
  if (command === undefined) return { ok: false, name: rawName };
  return { ok: true, command, args };
};

/** Commands whose name or alias starts with the current slash token. */
export const matchCommands = (
  draft: string,
  commands: readonly SlashCommand[],
): readonly SlashCommand[] => {
  const trimmed = draft.trimStart();
  if (!trimmed.startsWith("/") || /\s/u.test(trimmed)) return [];
  const prefix = trimmed.slice(1).toLowerCase();
  if (prefix === "") return [...commands];
  return commands.filter(
    (command) =>
      command.name.toLowerCase().startsWith(prefix) ||
      command.aliases?.some((alias) => alias.toLowerCase().startsWith(prefix)) === true,
  );
};
