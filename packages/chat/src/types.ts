/**
 * Shared types for the inline conversation UI.
 *
 * The state model is plain data and every transition is a pure reducer, so the
 * transcript renderer, the interactive loop and the Rust port all speak the
 * same vocabulary. Nothing here touches a terminal.
 */

import type { Painter } from "@buicl/core";
import type { PromptOptions } from "@buicl/prompt";

/** Status of an assistant message while it streams. */
export type AssistantStatus = "streaming" | "done" | "error";

/** Outcome of a tool invocation. */
export type ToolStatus = "running" | "done" | "error";

/** Tone of a system notice. */
export type SystemTone = "info" | "error";

/** One finalized or in-flight entry in the transcript. */
export type ChatItem =
  | { readonly id: number; readonly kind: "user"; readonly text: string }
  | {
    readonly id: number;
    readonly kind: "assistant";
    readonly text: string;
    readonly status: AssistantStatus;
  }
  | {
    readonly id: number;
    readonly kind: "tool";
    readonly callId: string;
    readonly name: string;
    readonly argsText?: string;
    readonly status: ToolStatus;
    readonly resultText?: string;
  }
  | {
    readonly id: number;
    readonly kind: "system";
    readonly text: string;
    readonly tone: SystemTone;
  };

/** Mutable-by-reducer conversation state. */
export interface ChatState {
  readonly items: readonly ChatItem[];
  /** Monotonic id source for items. */
  readonly nextId: number;
  /** Submitted inputs, oldest first; drives arrow-up history. */
  readonly history: readonly string[];
  /** Index into `history` while navigating, or null when editing the draft. */
  readonly historyIndex: number | null;
  /** Draft preserved while the user walks history. */
  readonly savedDraft: string;
  /** Current composer buffer. */
  readonly draft: string;
  /** Code-unit cursor inside `draft`. */
  readonly cursor: number;
}

/** Visual glyphs and labels; every field has a default in `theme.ts`. */
export interface ChatTheme {
  /** Prefix of the user's own lines. */
  readonly userGlyph: string;
  /** Prefix of the composer input line. */
  readonly promptGlyph: string;
  /** Prefix of a tool call card. */
  readonly toolGlyph: string;
  /** Marker for a successful tool call. */
  readonly okGlyph: string;
  /** Marker for a failed tool call. */
  readonly errorGlyph: string;
  /** Marker for a system notice. */
  readonly noticeGlyph: string;
  /** Bullet used for unordered markdown lists. */
  readonly bullet: string;
  /** Left bar of a markdown code block. */
  readonly codeBar: string;
  /** Left bar of a markdown quote. */
  readonly quoteBar: string;
  /** Cursor drawn inside the composer buffer. */
  readonly cursorGlyph: string;
  /** Spinner frames for a running tool. */
  readonly frames: readonly string[];
  /** Indentation applied to assistant markdown and tool cards. */
  readonly indent: number;
  /** Maximum result lines kept on a finalized tool card. */
  readonly toolResultLines: number;
  /** Maximum physical lines of the live streaming region. */
  readonly liveLines: number;
}

/** Options shared by the pure renderers. */
export interface RenderOptions {
  /** Terminal width in cells. Defaults to 80. */
  readonly width?: number;
  /** Palette; a disabled painter keeps output plain. */
  readonly painter?: Painter;
  /** Theme overrides. */
  readonly theme?: Partial<ChatTheme>;
  /** Spinner frame index for running tool cards. Defaults to 0. */
  readonly frame?: number;
}

/** What a tool start event carries. */
export interface ToolStart {
  readonly name: string;
  readonly id?: string;
  readonly args?: unknown;
}

/** What a tool end event carries. */
export interface ToolEnd {
  readonly id: string;
  readonly ok?: boolean;
  readonly result?: string;
}

/**
 * Sink handed to a {@link ChatHandler}.
 *
 * The handler streams the assistant reply through `delta` and reports tool
 * calls through `toolStart`/`toolEnd`; the session owns rendering.
 */
export interface ChatController {
  /** Aborted when the user cancels the current turn. */
  readonly signal: AbortSignal;
  /** Append a chunk of assistant text. */
  delta(text: string): void;
  /** Open a tool card and return its call id. */
  toolStart(call: ToolStart): string;
  /** Close a tool card. */
  toolEnd(call: ToolEnd): void;
  /** Append a system notice to the transcript. */
  notice(text: string, tone?: SystemTone): void;
}

/**
 * Produces one assistant turn for a submitted user message.
 *
 * Resolve when the turn is complete. Rejections are rendered as an error
 * notice instead of crashing the session.
 */
export type ChatHandler = (input: string, ctl: ChatController) => void | Promise<void>;

/** Result of one slash command invocation. */
export type SlashOutcome =
  | { readonly type: "continue" }
  | { readonly type: "clear" }
  | { readonly type: "exit" }
  | {
    readonly type: "notice";
    readonly text: string;
    readonly tone?: SystemTone;
  };

/** A user-registered slash command. */
export interface SlashCommand {
  /** Name without the leading slash. */
  readonly name: string;
  /** Alternative names. */
  readonly aliases?: readonly string[];
  /** One-line description for `/help`. */
  readonly description: string;
  /** Execute the command; arguments are the raw text after the name. */
  run(args: string): SlashOutcome | Promise<SlashOutcome>;
}

/** Why the chat loop ended. */
export type ChatExitReason = "exit" | "eof" | "interrupt";

/** Final state returned by {@link chat}. */
export interface ChatResult {
  readonly exitReason: ChatExitReason;
  readonly items: readonly ChatItem[];
  readonly history: readonly string[];
}

/** Options for {@link chat}. */
export interface ChatOptions extends PromptOptions {
  /** Supplies every assistant turn. */
  readonly handler: ChatHandler;
  /** Extra slash commands; `/help`, `/clear` and `/exit` are always present. */
  readonly commands?: readonly SlashCommand[];
  /** Inputs preloaded into arrow-up history. */
  readonly history?: readonly string[];
  /** Welcome block printed before the first prompt. */
  readonly welcome?: string;
  /** Render assistant markdown. Defaults to true. */
  readonly markdown?: boolean;
  /** Override the terminal width used by the pure renderers. */
  readonly width?: number;
  /** Override colour detection. */
  readonly color?: boolean;
  /** Theme overrides. */
  readonly theme?: Partial<ChatTheme>;
  /** Show the keybinding hint under the composer. Defaults to true. */
  readonly hints?: boolean;
}
