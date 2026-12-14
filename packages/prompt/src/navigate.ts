/** Key-driven list navigation shared by the interactive prompts. */

import type { Key } from "./keys.ts";

/** A key that aborts the prompt. */
export const isCancel = (key: Key): boolean =>
  key.type === "cancel" || key.type === "escape" || (key.type === "control" && key.key === "d");

/** Move `index` by `delta`, skipping rows rejected by `enabled`. */
const moveIndex = (
  index: number,
  delta: number,
  count: number,
  enabled: (at: number) => boolean,
  loop: boolean,
): number => {
  let at = index;
  for (let tries = 0; tries < count; tries++) {
    at += delta;
    if (at < 0) {
      if (!loop) return index;
      at = count - 1;
    } else if (at >= count) {
      if (!loop) return index;
      at = 0;
    }
    if (enabled(at)) return at;
  }
  return index;
};

/** First (or last) enabled row. */
export const edgeIndex = (
  count: number,
  enabled: (at: number) => boolean,
  fromEnd: boolean,
): number => {
  if (fromEnd) {
    for (let at = count - 1; at >= 0; at--) if (enabled(at)) return at;
  } else {
    for (let at = 0; at < count; at++) if (enabled(at)) return at;
  }
  return 0;
};

/**
 * Apply a navigation key to `index`.
 *
 * Returns the new index, or undefined when the key is not a navigation key.
 */
export const navigateIndex = (
  key: Key,
  index: number,
  count: number,
  page: number,
  enabled: (at: number) => boolean,
  loop: boolean,
): number | undefined => {
  if (key.type === "up") return moveIndex(index, -1, count, enabled, loop);
  if (key.type === "down") return moveIndex(index, 1, count, enabled, loop);
  if (key.type === "pageup") return moveIndex(index, -page, count, enabled, loop);
  if (key.type === "pagedown") return moveIndex(index, page, count, enabled, loop);
  if (key.type === "home") return edgeIndex(count, enabled, false);
  if (key.type === "end") return edgeIndex(count, enabled, true);
  if (key.type === "char") {
    if (key.value === "k") return moveIndex(index, -1, count, enabled, loop);
    if (key.value === "j") return moveIndex(index, 1, count, enabled, loop);
    if (key.value === "g") return edgeIndex(count, enabled, false);
    if (key.value === "G") return edgeIndex(count, enabled, true);
  }
  return undefined;
};
