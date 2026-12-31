/**
 * Pure key handling for the multi-line composer.
 *
 * The raw key generator and the grapheme-aware editor come from
 * `@buicl/prompt`; this module only decides what each key means for a chat
 * draft and maps it to a reducer action or a session intent.
 */

import { applyEdit } from "@buicl/prompt";
import type { Key } from "@buicl/prompt";
import { matchCommands } from "./commands.ts";
import type { ChatAction } from "./state.ts";
import type { ChatState, SlashCommand } from "./types.ts";

/** Result of feeding one key to the composer. */
export type ComposerEvent =
  | { readonly type: "submit"; readonly text: string }
  | { readonly type: "exit" }
  | { readonly type: "sigint" }
  | { readonly type: "action"; readonly action: ChatAction }
  | { readonly type: "noop" };

interface LineRange {
  readonly start: number;
  readonly end: number;
}

/** Code-unit ranges of each explicit (`\n`-separated) line. */
const lineRanges = (value: string): LineRange[] => {
  const ranges: LineRange[] = [];
  let start = 0;
  for (const part of value.split("\n")) {
    ranges.push({ start, end: start + part.length });
    start += part.length + 1;
  }
  return ranges;
};

const currentLineIndex = (
  value: string,
  cursor: number,
): { ranges: LineRange[]; index: number } => {
  const ranges = lineRanges(value);
  const found = ranges.findIndex((range) => cursor >= range.start && cursor <= range.end);
  return { ranges, index: found === -1 ? ranges.length - 1 : found };
};

/** Move the cursor vertically across explicit lines, keeping the column. */
const moveVertical = (value: string, cursor: number, direction: -1 | 1): number => {
  const { ranges, index } = currentLineIndex(value, cursor);
  const from = ranges[index];
  const target = ranges[index + direction];
  if (from === undefined || target === undefined) return cursor;
  const column = cursor - from.start;
  return target.start + Math.min(column, target.end - target.start);
};

const editAction = (value: string, cursor: number): ComposerEvent => ({
  type: "action",
  action: { type: "edit", value, cursor },
});

/**
 * Map one keypress to a composer event.
 *
 * @param state - Current chat state (draft, cursor and history).
 * @param key - Decoded keypress from the prompt key generator.
 * @param commands - Registry used for Tab completion.
 */
export const composerKey = (
  state: ChatState,
  key: Key,
  commands: readonly SlashCommand[],
): ComposerEvent => {
  switch (key.type) {
    case "enter": {
      if (state.draft.trim() === "") return { type: "noop" };
      return { type: "submit", text: state.draft };
    }

    case "newline": {
      const next = applyEdit(
        { value: state.draft, cursor: state.cursor },
        { type: "char", value: "\n" },
      );
      return editAction(next.value, next.cursor);
    }

    case "tab": {
      const match = matchCommands(state.draft, commands)[0];
      if (match === undefined) return { type: "noop" };
      const value = `/${match.name} `;
      return editAction(value, value.length);
    }

    case "cancel":
      return { type: "sigint" };

    case "control":
      if (key.key === "d" && state.draft === "") return { type: "exit" };
      return viaEditor(state, key);

    case "up": {
      const { index } = currentLineIndex(state.draft, state.cursor);
      if (index <= 0) return { type: "action", action: { type: "historyPrev" } };
      return editAction(state.draft, moveVertical(state.draft, state.cursor, -1));
    }

    case "down": {
      const { ranges, index } = currentLineIndex(state.draft, state.cursor);
      if (index >= ranges.length - 1) {
        return { type: "action", action: { type: "historyNext" } };
      }
      return editAction(state.draft, moveVertical(state.draft, state.cursor, 1));
    }

    case "left":
    case "right":
    case "home":
    case "end":
    case "backspace":
    case "delete":
    case "space":
    case "char":
      return viaEditor(state, key);

    default:
      return { type: "noop" };
  }
};

/** Route an editing key through the shared grapheme-aware editor. */
const viaEditor = (state: ChatState, key: Key): ComposerEvent => {
  const next = applyEdit({ value: state.draft, cursor: state.cursor }, key);
  if (next.value === state.draft && next.cursor === state.cursor) return { type: "noop" };
  return editAction(next.value, next.cursor);
};
