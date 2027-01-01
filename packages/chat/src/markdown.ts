/**
 * Public entry for the chat Markdown renderer.
 *
 * The implementation is split by responsibility under `./markdown/`:
 *
 * - `style.ts`   — inline style flags and ANSI painting
 * - `wrap.ts`    — styled-unit greedy wrapping engine
 * - `inline.ts`  — inline tokenizer and {@link renderInline}
 * - `blocks.ts`  — block parser/renderer and {@link renderMarkdown}
 *
 * This module re-exports the public API so existing `./markdown.ts` imports
 * (and the package barrel) keep working unchanged.
 */

export { renderInline } from "./markdown/inline.ts";
export { renderMarkdown } from "./markdown/blocks.ts";
export type { MarkdownOptions } from "./markdown/blocks.ts";
