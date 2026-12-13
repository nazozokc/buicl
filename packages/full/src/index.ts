/**
 * `@buicl/full` — the complete toolkit: core plus prompts, configuration,
 * completion and manpages.
 */

export * from "@buicl/core";
export { SUPPORTED_SHELLS } from "./completion/index.ts";
export type { FullCli } from "./define.ts";
export { defineCli } from "./define.ts";
export * from "./prompt/index.ts";
