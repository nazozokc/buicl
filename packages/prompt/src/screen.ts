/** Terminal drawing helpers shared by the interactive prompts. */

import type { Writable } from "node:stream";

/** Clear a block of `lines` drawn above the cursor. */
export const clearLines = (output: Writable | undefined, lines: number): void => {
  if (lines <= 0) return;
  (output ?? process.stdout).write(`\u001b[${lines}A\r\u001b[J`);
};

/**
 * First visible row of a `limit`-row window centred on `index`.
 *
 * Keeps the selected row on screen while scrolling through long lists.
 */
export const windowStart = (index: number, total: number, limit: number): number =>
  Math.max(0, Math.min(index - Math.floor(limit / 2), total - limit));
