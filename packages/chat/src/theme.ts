/** Default glyphs, labels and limits for the conversation renderer. */

import type { ChatTheme } from "./types.ts";

/**
 * The default theme.
 *
 * Glyphs are chosen from the same conservative set as the render package
 * (`✔`, `✖`, `⚠`, braille frames), and every layout character is counted as
 * one cell by the width table so TS and Rust output stays byte-identical.
 */
export const defaultTheme: ChatTheme = Object.freeze({
  userGlyph: "❯",
  promptGlyph: "❯",
  toolGlyph: "⚙",
  okGlyph: "✔",
  errorGlyph: "✖",
  noticeGlyph: "⚠",
  bullet: "•",
  codeBar: "│",
  quoteBar: "│",
  cursorGlyph: "▏",
  frames: Object.freeze(["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"]),
  indent: 2,
  toolResultLines: 6,
  liveLines: 12,
});

/** Merge caller overrides onto the default theme. */
export const resolveTheme = (overrides?: Partial<ChatTheme>): ChatTheme =>
  overrides === undefined ? defaultTheme : { ...defaultTheme, ...overrides };
