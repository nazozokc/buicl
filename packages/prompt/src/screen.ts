/** Terminal drawing helpers shared by the interactive prompts. */

import { wrapText } from "@buicl/core";
import type { Writable } from "node:stream";

/** Terminal columns of an output stream, defaulting to 80 when unknown. */
export const columnsOf = (output: Writable | undefined): number => {
  const columns = (output as { columns?: number } | undefined)?.columns;
  return columns !== undefined && columns > 0 ? columns : 80;
};

/** Clear a block of `lines` drawn above the cursor. */
export const clearLines = (output: Writable | undefined, lines: number): void => {
  if (lines <= 0) return;
  (output ?? process.stdout).write(`\u001b[${lines}A\r\u001b[J`);
};

/**
 * Write `rows`, wrapping each to the terminal width, and return the number of
 * physical lines drawn.
 *
 * The returned count feeds `clearLines`, so a row that wraps no longer leaves
 * residue behind on the next redraw.
 */
export const renderRows = (output: Writable | undefined, rows: readonly string[]): number => {
  const target = output ?? process.stdout;
  const columns = columnsOf(target);
  const lines: string[] = [];
  for (const row of rows) lines.push(...wrapText(row, columns));
  target.write(`${lines.join("\n")}\n`);
  return lines.length;
};

/** Erase a drawn list and write its final one-line summary. */
export const finishList = (output: Writable | undefined, drawn: number, summary: string): void => {
  const target = output ?? process.stdout;
  clearLines(target, drawn);
  target.write(`${summary}\n`);
};

/**
 * First visible row of a `limit`-row window centred on `index`.
 *
 * Keeps the selected row on screen while scrolling through long lists.
 */
export const windowStart = (index: number, total: number, limit: number): number =>
  Math.max(0, Math.min(index - Math.floor(limit / 2), total - limit));
