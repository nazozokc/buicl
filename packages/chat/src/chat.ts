/**
 * The inline conversation entry point.
 *
 * This module is the composition root: it resolves streams, width, colour,
 * theme and the command registry, prints the welcome block and delegates the
 * actual loop to the mode-specific modules under `./chat/`.
 *
 * - `./chat/piped.ts` — line-based input for pipes/redirected streams
 * - `./chat/tty.ts`   — raw-mode key loop with a redrawn composer
 * - `./chat/turn.ts`  — one handler turn, streaming and the live region
 * - `./chat/slash.ts` — slash-command side effects
 * - `./chat/transcript.ts` — finalized item output
 *
 * The loop never calls `process.exit`; it returns a {@link ChatResult}.
 */

import { createPainter, detectColor } from "@buicl/core";
import { columnsOf, isInteractive } from "@buicl/prompt";
import { runPiped } from "./chat/piped.ts";
import { runTty } from "./chat/tty.ts";
import type { SessionEnv } from "./chat/session.ts";
import { createCommands } from "./commands.ts";
import { renderWelcome } from "./render.ts";
import { resolveTheme } from "./theme.ts";
import type { ChatOptions, ChatResult } from "./types.ts";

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

  const env: SessionEnv = {
    input,
    output,
    width,
    painter,
    theme,
    commands,
    handler: options.handler,
    hints: options.hints,
    history: options.history ?? [],
  };

  if (options.welcome !== undefined && options.welcome !== "") {
    output.write(`${renderWelcome(options.welcome, { width, painter, theme })}\n\n`);
  }

  return interactive ? runTty(env) : runPiped(env);
};
