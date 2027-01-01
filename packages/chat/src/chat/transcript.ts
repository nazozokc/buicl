/**
 * Writing finalized transcript items to the output stream.
 *
 * The live region is owned by the turn runner and redrawn in place; once a
 * turn (or a slash notice) is finalized, its items are printed once as stable
 * blocks. This module is the only place that writes those blocks.
 */

import type { Writable } from "node:stream";
import { renderItem } from "../render.ts";
import type { ChatState } from "../types.ts";
import type { RenderCtx } from "./session.ts";

/** Write finalized items from `committed` onward, one block per item. */
export const printNewItems = (
  output: Writable,
  state: ChatState,
  committed: number,
  options: RenderCtx,
): number => {
  const fresh = state.items.slice(committed);
  for (const item of fresh) {
    output.write(`${renderItem(item, options)}\n\n`);
  }
  return state.items.length;
};
