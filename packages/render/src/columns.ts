/**
 * Multi-column layout for short items such as command lists, like `ls`.
 *
 * Pure layout over display width; no IO or process access.
 */

import { displayWidth, padEnd } from "@buicl/core";

/** Multi-column layout for short items such as command lists. */
export interface ColumnsOptions {
  /** Total width in cells. Defaults to 80. */
  readonly width?: number;
  /** Spaces between columns. Defaults to 2. */
  readonly gap?: number;
  /** Fill rows left-to-right (default) or columns top-to-bottom, like `ls`. */
  readonly direction?: "row" | "column";
}

/**
 * Lay items out in as many columns as fit.
 *
 * @param items - Cells to place, row by row.
 * @param options - Available width and spacing.
 */
export const columns = (items: readonly string[], options: ColumnsOptions = {}): string => {
  if (items.length === 0) return "";

  const width = options.width ?? 80;
  const gap = options.gap ?? 2;
  const cell = Math.max(...items.map((item) => displayWidth(item)));
  const count = Math.max(1, Math.floor((width + gap) / (cell + gap)));

  // Column-major order keeps a list readable top-to-bottom inside each column;
  // the slots are placed by index and holes (a short last column) are dropped.
  const ordered: (string | undefined)[] = [];
  if (options.direction === "column") {
    const rows = Math.ceil(items.length / count);
    items.forEach((item, at) => {
      const column = Math.floor(at / rows);
      const row = at % rows;
      ordered[row * count + column] = item;
    });
  } else {
    ordered.push(...items);
  }

  const lines: string[] = [];
  for (let index = 0; index < ordered.length; index += count) {
    const row = ordered
      .slice(index, index + count)
      .filter((item): item is string => item !== undefined);
    if (row.length === 0) continue;
    lines.push(row.map((item) => padEnd(item, cell)).join(" ".repeat(gap)).trimEnd());
  }

  return lines.join("\n");
};
