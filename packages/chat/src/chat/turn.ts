/**
 * Executing one handler turn and owning its live region.
 *
 * The handler streams assistant deltas, tool cards and notices through a
 * {@link ChatController}. While an interactive TTY is attached the newest
 * tail of the transcript is redrawn in a capped live region with a spinner;
 * in piped mode nothing is redrawn and the finalized blocks are printed once
 * by the caller's transcript helper.
 */

import { clearLines } from "@buicl/prompt";
import type { Writable } from "node:stream";
import { renderTranscript, tailLines } from "../render.ts";
import { reduceChat } from "../state.ts";
import type { ChatAction } from "../state.ts";
import type {
  ChatController,
  ChatHandler,
  ChatState,
} from "../types.ts";
import { printNewItems } from "./transcript.ts";
import type { RenderCtx } from "./session.ts";

/** Inputs for {@link executeTurn}. */
export interface TurnOptions extends RenderCtx {
  readonly handler: ChatHandler;
  readonly output: Writable;
  readonly interactive: boolean;
  readonly signal: AbortSignal;
}

/** Stringify tool arguments for the card header without throwing on cycles. */
const argsTextOf = (args: unknown): string | undefined => {
  if (args === undefined) return undefined;
  if (typeof args === "string") return args;
  try {
    return JSON.stringify(args);
  } catch {
    return String(args);
  }
};

/** Execute one handler turn, owning the live region and final output. */
export const executeTurn = async (
  text: string,
  initial: ChatState,
  committed: number,
  options: TurnOptions,
): Promise<ChatState> => {
  const { handler, output, width, painter, theme, interactive, signal } = options;
  let state = initial;
  let liveDrawn = 0;
  let frame = 0;
  const runningTools = new Set<string>();

  const dispatch = (action: ChatAction): void => {
    state = reduceChat(state, action);
  };

  const hasStreaming = (): boolean =>
    state.items.some((item) => item.kind === "assistant" && item.status === "streaming");

  const finishStreaming = (status: "done" | "error" = "done"): void => {
    if (hasStreaming()) dispatch({ type: "assistantFinish", status });
  };

  const renderOptions: RenderCtx = { width, painter, theme };

  const paintLive = (): void => {
    if (!interactive) return;
    const slice = state.items.slice(committed);
    let block = renderTranscript(slice, { ...renderOptions, frame });
    if (slice.length === 0) {
      const glyph = theme.frames[frame % theme.frames.length] ?? "";
      block = `${" ".repeat(theme.indent)}${painter.cyan(glyph)} ${painter.dim("thinking")}`;
    }
    block = tailLines(block, theme.liveLines);
    clearLines(output, liveDrawn);
    output.write(`${block}\n`);
    liveDrawn = block.split("\n").length;
  };

  let timer: ReturnType<typeof setInterval> | undefined;
  if (interactive) {
    paintLive();
    timer = setInterval(() => {
      frame += 1;
      paintLive();
    }, 80);
    timer.unref?.();
  }

  const controller: ChatController = {
    signal,
    delta(chunk) {
      if (signal.aborted) return;
      if (!hasStreaming()) dispatch({ type: "assistantStart" });
      dispatch({ type: "delta", text: chunk });
      paintLive();
    },
    toolStart(call) {
      finishStreaming();
      const callId = call.id ?? `tool-${state.nextId}`;
      const argsText = argsTextOf(call.args);
      dispatch({
        type: "toolStart",
        callId,
        name: call.name,
        ...(argsText === undefined ? {} : { argsText }),
      });
      runningTools.add(callId);
      paintLive();
      return callId;
    },
    toolEnd(call) {
      const status = call.ok === false ? "error" : "done";
      dispatch({
        type: "toolEnd",
        callId: call.id,
        status,
        ...(call.result === undefined ? {} : { resultText: call.result }),
      });
      runningTools.delete(call.id);
      paintLive();
    },
    notice(message, tone) {
      dispatch({ type: "system", text: message, ...(tone === undefined ? {} : { tone }) });
      paintLive();
    },
  };

  try {
    await handler(text, controller);
    finishStreaming("done");
  } catch (error) {
    finishStreaming("error");
    const message = error instanceof Error ? error.message : String(error);
    dispatch({ type: "system", text: `Error: ${message}`, tone: "error" });
  } finally {
    for (const callId of runningTools) {
      dispatch({ type: "toolEnd", callId, status: "error", resultText: "interrupted" });
    }
    runningTools.clear();
    if (timer !== undefined) clearInterval(timer);
    if (interactive) clearLines(output, liveDrawn);
    printNewItems(output, state, committed, renderOptions);
  }

  return state;
};
