/**
 * `@buicl/full` — the complete toolkit: core plus prompts, configuration,
 * completion and manpages.
 */

export { SUPPORTED_SHELLS } from "@buicl/completion";
export * from "@buicl/core";
export * from "@buicl/prompt";
export type { FullCli } from "./define.ts";
export { defineCli } from "./define.ts";
