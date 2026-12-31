/**
 * The inline conversation loop.
 *
 * Two IO modes share the same state, reducer and renderers:
 *
 * - A raw-mode TTY gets a redrawn multi-line composer, live streaming region
 *   with a spinner, slash-command menu and Ctrl+C/Esc cancellation.
 * - Piped/non-TTY streams use line input (a trailing `\\` continues a line),
 *   print each finalized block once and emit no cursor escapes, so output is
 *   deterministic for captured IO and parity tests.
 *
 * The loop never calls `process.exit`; it returns a {@link ChatResult}.
 */

import { createPainter, detectColor } from "@buicl/core";
import type { Painter } from "@buicl/core";
import {
  clearLines,
  columnsOf,
  isInteractive,
  keypresses,
  withInterface,
} from "@buicl/prompt";
import type { Writable } from "node:stream";
import { composerKey } from "./composer.ts";
import { createCommands, matchCommands, resolveSlash } from "./commands.ts";
import type { SlashResolution } from "./commands.ts";
import {
  renderComposer,
  renderItem,
  renderTranscript,
  renderWelcome,
  tailLines,
} from "./render.ts";
import { createChatState, reduceChat } from "./state.ts";
import type { ChatAction } from "./state.ts";
import { resolveTheme } from "./theme.ts";
import type {
  ChatController,
  ChatExitReason,
  ChatHandler,
  ChatOptions,
  ChatResult,
  ChatState,
  ChatTheme,
} from "./types.ts";

/** Resolved rendering context shared by the loop helpers. */
interface RenderCtx {
  readonly width: number;
  readonly painter: Painter;
  readonly theme: ChatTheme;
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

/** Write finalized items from `committed` onward, one block per item. */
const printNewItems = (
  output: Writable,
  state: ChatState,
  committed: number,
  options: RenderCtx,
): number => {
  const fresh = state.items.slice(committed);
  for (const item of fresh) {
    output.write(`${renderItem(item, options)}\n\n`);
  }
  return state.items.length;
};

/** Inputs for {@link executeTurn}. */
interface TurnOptions extends RenderCtx {
  readonly handler: ChatHandler;
  readonly output: Writable;
  readonly interactive: boolean;
  readonly signal: AbortSignal;
}

/** Execute one handler turn, owning the live region and final output. */
const executeTurn = async (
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

  const renderOptions = { width, painter, theme };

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

/** Result of processing one submitted line in the outer loop. */
type LineResult =
  | { readonly kind: "continue"; readonly state: ChatState; readonly committed: number }
  | { readonly kind: "exit"; readonly reason: ChatExitReason };

/** Resolve and apply a slash command, returning the resulting state. */
const runSlash = async (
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

/**
 * Start an inline conversation.
 *
 * @param options - Streams, handler, commands, theme and rendering options.
 * @returns The exit reason, final items and input history.
 */
export const chat = async (options: ChatOptions): Promise<ChatResult> => {
  const input = options.input ?? process.stdin;
  const output = options.output ?? process.stdout;
  const interactive = isInteractive({ input, output });
  const width = options.width ?? columnsOf(output) ?? 80;
  const outputTTY = Boolean((output as { isTTY?: boolean }).isTTY);
  const color = options.color ?? detectColor(process.env, outputTTY);
  const painter = createPainter(color);
  const theme = resolveTheme(options.theme);
  const commands = createCommands(options.commands);
  const renderOptions = { width, painter, theme };

  let state = createChatState(options.history);
  let committed = 0;

  if (options.welcome !== undefined && options.welcome !== "") {
    output.write(`${renderWelcome(options.welcome, renderOptions)}\n\n`);
  }

  const finish = (reason: ChatExitReason): ChatResult => ({
    exitReason: reason,
    items: state.items,
    history: state.history,
  });

  // ------------------------------------------------------------- piped mode
  if (!interactive) {
    return withInterface(options, async (question) => {
      const ask = async (): Promise<string | null> => {
        let buffer = "";
        let first = true;
        for (;;) {
          const prompt = first ? `${theme.promptGlyph} ` : `${" ".repeat(2)}… `;
          let line: string;
          try {
            line = await question(prompt);
          } catch {
            return null;
          }
          if (line.endsWith("\\")) {
            buffer += `${line.slice(0, -1)}\n`;
            first = false;
            continue;
          }
          buffer += line;
          return buffer;
        }
      };

      for (;;) {
        const text = await ask();
        if (text === null) return finish("eof");
        if (text.trim() === "") continue;

        const slash = resolveSlash(text, commands);
        if (slash !== undefined) {
          if (!slash.ok) {
            state = reduceChat(state, {
              type: "system",
              text: `Unknown command /${slash.name}. Type /help.`,
              tone: "error",
            });
            printNewItems(output, state, state.items.length - 1, renderOptions);
            continue;
          }
          const result = await runSlash(slash, state, output, renderOptions);
          if (result.kind === "exit") return finish(result.reason);
          state = result.state;
          committed = result.committed;
          continue;
        }

        state = reduceChat(state, { type: "submit", text });
        printNewItems(output, state, committed, renderOptions);
        committed = state.items.length;
        state = await executeTurn(text, state, committed, {
          handler: options.handler,
          output,
          width,
          painter,
          theme,
          interactive: false,
          signal: new AbortController().signal,
        });
        committed = state.items.length;
      }
    });
  }

  // --------------------------------------------------------------- TTY mode
  let composerDrawn = 0;
  let armed = false;
  let activeAbort: AbortController | null = null;
  let turnRunning = false;

  const drawComposer = (warning?: string): void => {
    const matches = matchCommands(state.draft, commands);
    const block = renderComposer(state.draft, state.cursor, {
      ...renderOptions,
      matches,
      ...(options.hints === undefined ? {} : { hint: options.hints }),
      ...(warning === undefined ? {} : { hint: false }),
    });
    const content = warning === undefined ? block : `${block}\n${painter.yellow(warning)}`;
    clearLines(output, composerDrawn);
    output.write(`${content}\n`);
    composerDrawn = content.split("\n").length;
  };

  drawComposer();

  const keyGenerator = keypresses({ input, output });

  try {
    for await (const key of keyGenerator) {
      if (turnRunning) {
        if (key.type === "cancel" || key.type === "escape") activeAbort?.abort();
        continue;
      }

      const event = composerKey(state, key, commands);

      if (event.type === "action") {
        state = reduceChat(state, event.action);
        armed = false;
        drawComposer();
        continue;
      }

      if (event.type === "noop") continue;

      if (event.type === "sigint") {
        if (state.draft !== "") {
          state = reduceChat(state, { type: "edit", value: "", cursor: 0 });
          armed = false;
          drawComposer();
        } else if (armed) {
          clearLines(output, composerDrawn);
          composerDrawn = 0;
          return finish("interrupt");
        } else {
          armed = true;
          drawComposer("Press Ctrl+C again to exit.");
        }
        continue;
      }

      if (event.type === "exit") {
        clearLines(output, composerDrawn);
        composerDrawn = 0;
        return finish("exit");
      }

      // submit
      clearLines(output, composerDrawn);
      composerDrawn = 0;
      armed = false;

      const slash = resolveSlash(event.text, commands);
      if (slash !== undefined) {
        if (!slash.ok) {
          state = reduceChat(state, {
            type: "system",
            text: `Unknown command /${slash.name}. Type /help.`,
            tone: "error",
          });
          printNewItems(output, state, state.items.length - 1, renderOptions);
          drawComposer();
          continue;
        }
        const result = await runSlash(slash, state, output, renderOptions);
        if (result.kind === "exit") return finish(result.reason);
        state = result.state;
        committed = result.committed;
        drawComposer();
        continue;
      }

      state = reduceChat(state, { type: "submit", text: event.text });
      printNewItems(output, state, committed, renderOptions);
      committed = state.items.length;

      turnRunning = true;
      const abort = new AbortController();
      activeAbort = abort;
      // Run the turn without awaiting inside the key loop, so cancellation
      // keys keep being read while the handler streams.
      void executeTurn(event.text, state, committed, {
        handler: options.handler,
        output,
        width,
        painter,
        theme,
        interactive: true,
        signal: abort.signal,
      })
        .then((next) => {
          state = next;
          committed = state.items.length;
        })
        .catch(() => {
          // executeTurn already renders handler failures; this guards the loop.
        })
        .finally(() => {
          turnRunning = false;
          activeAbort = null;
          drawComposer();
        });
    }
  } finally {
    await keyGenerator.return?.(undefined);
  }

  return finish("eof");
};
