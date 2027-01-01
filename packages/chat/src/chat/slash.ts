/**
 * Applying a resolved slash command and reporting unknown names.
 *
 * Resolution/parsing lives in `../commands.ts`; this module owns the side
 * effects a command outcome has on state and the output stream (the `/clear`
 * separator and one-shot notices). The two input loops share this so slash
 * handling stays identical in piped and TTY mode.
 */

import type { Writable } from "node:stream";
import type { SlashResolution } from "../commands.ts";
import { reduceChat } from "../state.ts";
import type { ChatExitReason, ChatState } from "../types.ts";
import { printNewItems } from "./transcript.ts";
import type { RenderCtx } from "./session.ts";

/** Result of processing one submitted slash line in the outer loop. */
export type LineResult =
  | { readonly kind: "continue"; readonly state: ChatState; readonly committed: number }
  | { readonly kind: "exit"; readonly reason: ChatExitReason };

/**
 * Append the standard unknown-command error, print just that new item and
 * return the resulting state with the advanced committed cursor.
 *
 * The cursor must move past the printed notice; otherwise the next
 * `printNewItems` call starts from the old index and prints the same notice
 * again alongside the following message.
 */
export const reportUnknownCommand = (
  output: Writable,
  state: ChatState,
  name: string,
  renderOptions: RenderCtx,
): Extract<LineResult, { kind: "continue" }> => {
  const next = reduceChat(state, {
    type: "system",
    text: `Unknown command /${name}. Type /help.`,
    tone: "error",
  });
  printNewItems(output, next, next.items.length - 1, renderOptions);
  return { kind: "continue", state: next, committed: next.items.length };
};

/** Resolve and apply a slash command, returning the resulting state. */
export const runSlash = async (
  resolution: Extract<SlashResolution, { ok: true }>,
  state: ChatState,
  output: Writable,
  renderOptions: RenderCtx,
): Promise<LineResult> => {
  const outcome = await resolution.command.run(resolution.args);
  if (outcome.type === "exit") return { kind: "exit", reason: "exit" };
  if (outcome.type === "clear") {
    output.write(`${renderOptions.painter.dim("─".repeat(renderOptions.width))}\n\n`);
    return { kind: "continue", state: reduceChat(state, { type: "clear" }), committed: 0 };
  }
  if (outcome.type === "notice") {
    const next = reduceChat(state, {
      type: "system",
      text: outcome.text,
      ...(outcome.tone === undefined ? {} : { tone: outcome.tone }),
    });
    printNewItems(output, next, next.items.length - 1, renderOptions);
    return { kind: "continue", state: next, committed: next.items.length };
  }
  return { kind: "continue", state, committed: state.items.length };
};
