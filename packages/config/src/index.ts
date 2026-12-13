/**
 * `@buicl/full/config` — JSON configuration in the XDG location.
 *
 * Paths (`path.ts`), default merging (`merge.ts`) and file loading (`load.ts`)
 * are separate so only the loader touches the filesystem.
 */

export * from "./errors.ts";
export * from "./load.ts";
export * from "./merge.ts";
export * from "./path.ts";
export * from "./save.ts";
