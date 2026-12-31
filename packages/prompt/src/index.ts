/**
 * `@buicl/full/prompt` — interactive prompts over any readable/writable stream.
 *
 * Line prompts live in `line.ts`, key-driven lists in `list.ts`, filterable
 * text in `autocomplete.ts`, secret input in `secret.ts`, and the shared
 * reader that keeps buffered lines across calls in `reader.ts`.
 *
 * The low-level key generator (`keys.ts`), grapheme editor (`edit.ts`) and
 * screen helpers (`screen.ts`) are exported for custom full-screen or
 * conversation-style surfaces built on the same primitives.
 */

export * from "./autocomplete.ts";
export * from "./edit.ts";
export * from "./editor.ts";
export * from "./errors.ts";
export * from "./keys.ts";
export * from "./line.ts";
export * from "./list.ts";
export type { PromptOptions } from "./reader.ts";
export { withInterface } from "./reader.ts";
export * from "./search.ts";
export * from "./secret.ts";
export { clearLines, columnsOf } from "./screen.ts";
