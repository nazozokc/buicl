/**
 * The raw-mode TTY key loop.
 *
 * Owns the redrawn multi-line composer, the double-Ctrl+C exit arming and the
 * abort controller for a running turn. While a turn streams, keys other than
 * cancel/escape are swallowed so the composer cannot mutate under the live
 * region. The actual turn rendering lives in `./turn.ts`.
 */

import { clearLines, keypresses } from "@buicl/prompt";
import { matchCommands, resolveSlash } from "../commands.ts";
import { composerKey } from "../composer.ts";
import { renderComposer } from "../render.ts";
import { createChatState, reduceChat } from "../state.ts";
import type { ChatResult } from "../types.ts";
import { executeTurn } from "./turn.ts";
import { reportUnknownCommand, runSlash } from "./slash.ts";
import { printNewItems } from "./transcript.ts";
import { finishChat } from "./session.ts";
import type { RenderCtx, SessionEnv } from "./session.ts";

/** Run the chat loop with a redrawn composer over an interactive TTY. */
export const runTty = async (env: SessionEnv): Promise<ChatResult> => {
  const { input, output, width, painter, theme, commands, handler } = env;
  const renderOptions: RenderCtx = { width, painter, theme };

  let state = createChatState(env.history);
  let committed = 0;

  let composerDrawn = 0;
  let armed = false;
  let activeAbort: AbortController | null = null;
  let turnRunning = false;

  const drawComposer = (warning?: string): void => {
    const matches = matchCommands(state.draft, commands);
    const block = renderComposer(state.draft, state.cursor, {
      ...renderOptions,
      matches,
      ...(env.hints === undefined ? {} : { hint: env.hints }),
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
          return finishChat(state, "interrupt");
        } else {
          armed = true;
          drawComposer("Press Ctrl+C again to exit.");
        }
        continue;
      }

      if (event.type === "exit") {
        clearLines(output, composerDrawn);
        composerDrawn = 0;
        return finishChat(state, "exit");
      }

      // submit
      clearLines(output, composerDrawn);
      composerDrawn = 0;
      armed = false;

      const slash = resolveSlash(event.text, commands);
      if (slash !== undefined) {
        // Slash lines are not appended as user items, so the submit reducer
        // never clears the composer; reset the draft and history cursor here.
        state = reduceChat(state, { type: "edit", value: "", cursor: 0 });

        if (!slash.ok) {
          const result = reportUnknownCommand(output, state, slash.name, renderOptions);
          state = result.state;
          committed = result.committed;
          drawComposer();
          continue;
        }
        const result = await runSlash(slash, state, output, renderOptions);
        if (result.kind === "exit") return finishChat(state, result.reason);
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
        handler,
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

  return finishChat(state, "eof");
};
