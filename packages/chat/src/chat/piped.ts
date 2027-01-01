/**
 * The non-interactive (piped/redirected) input loop.
 *
 * Lines come from the shared readline interface; a trailing `\\` continues a
 * line. There are no cursor escapes or live redraws, so output is
 * deterministic for captured IO and parity tests.
 */

import { withInterface } from "@buicl/prompt";
import { resolveSlash } from "../commands.ts";
import { createChatState, reduceChat } from "../state.ts";
import type { ChatResult } from "../types.ts";
import { executeTurn } from "./turn.ts";
import { reportUnknownCommand, runSlash } from "./slash.ts";
import { printNewItems } from "./transcript.ts";
import { finishChat } from "./session.ts";
import type { SessionEnv } from "./session.ts";

/** Run the chat loop over line-based, non-TTY streams. */
export const runPiped = (env: SessionEnv): Promise<ChatResult> => {
  const { input, output, width, painter, theme, commands, handler } = env;
  const renderOptions = { width, painter, theme };

  return withInterface({ input, output }, async (question) => {
    let state = createChatState(env.history);
    let committed = 0;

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
      if (text === null) return finishChat(state, "eof");
      if (text.trim() === "") continue;

      const slash = resolveSlash(text, commands);
      if (slash !== undefined) {
        if (!slash.ok) {
          const result = reportUnknownCommand(output, state, slash.name, renderOptions);
          state = result.state;
          committed = result.committed;
          continue;
        }
        const result = await runSlash(slash, state, output, renderOptions);
        if (result.kind === "exit") return finishChat(state, result.reason);
        state = result.state;
        committed = result.committed;
        continue;
      }

      state = reduceChat(state, { type: "submit", text });
      printNewItems(output, state, committed, renderOptions);
      committed = state.items.length;
      state = await executeTurn(text, state, committed, {
        handler,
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
};
