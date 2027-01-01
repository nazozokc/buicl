/**
 * Shared types for the chat session orchestration.
 *
 * `chat.ts` resolves streams, palette, theme and the command registry once and
 * hands a {@link SessionEnv} to the piped or TTY loop. The loops, turn runner
 * and slash-command runner share the resolved rendering context and the
 * result constructor defined here.
 */

import type { Painter } from "@buicl/core";
import type { Readable, Writable } from "node:stream";
import type {
  ChatExitReason,
  ChatHandler,
  ChatResult,
  ChatState,
  ChatTheme,
  SlashCommand,
} from "../types.ts";

/** Resolved width/palette/theme shared by the loop helpers. */
export interface RenderCtx {
  readonly width: number;
  readonly painter: Painter;
  readonly theme: ChatTheme;
}

/** Everything the piped and TTY loops share after `chat()` resolves defaults. */
export interface SessionEnv extends RenderCtx {
  readonly input: Readable;
  readonly output: Writable;
  readonly commands: readonly SlashCommand[];
  readonly handler: ChatHandler;
  /** Raw `options.hints`; undefined keeps the composer's default (shown). */
  readonly hints: boolean | undefined;
  readonly history: readonly string[];
}

/** Build the final result from the current state and exit reason. */
export const finishChat = (state: ChatState, reason: ChatExitReason): ChatResult => ({
  exitReason: reason,
  items: state.items,
  history: state.history,
});
