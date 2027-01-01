/**
 * Aligned text tables measured in terminal cells.
 *
 * Cells wrap on display width (CJK and ANSI aware) and columns align left,
 * right or center. Pure: no IO or process access.
 */

import { createPainter, displayWidth, padEnd, wrapText } from "@buicl/core";
import type { Painter } from "@buicl/core";

/** Pad on the left to a cell width, for right-aligned columns. */
const padStart = (text: string, width: number): string =>
  " ".repeat(Math.max(0, width - displayWidth(text))) + text;

/** Alignment of one table column. */
export type Align = "left" | "right" | "center";

/** A plain text table; widths are measured in terminal cells, not code units. */
export interface TableOptions {
  /** Optional header row, rendered bold. */
  readonly head?: readonly string[];
  readonly rows: readonly (readonly string[])[];
  /** Per-column alignment; defaults to left. */
  readonly align?: readonly Align[];
  /** Spaces between columns. Defaults to 2. */
  readonly gap?: number;
  /**
   * Wrap cells to this many cells per column.
   *
   * A number applies to every column, an array to each column in turn. Cells
   * that already contain ANSI escapes are left on one line rather than
   * mis-measured.
   */
  readonly maxWidth?: number | readonly number[];
  readonly painter?: Painter;
}

/** One column's wrap limit, when it is a positive number. */
const maxWidthOf = (
  maxWidth: number | readonly number[] | undefined,
  column: number,
): number | undefined => {
  if (maxWidth === undefined) return undefined;
  const value = typeof maxWidth === "number" ? maxWidth : maxWidth[column];
  return value === undefined || value < 1 ? undefined : value;
};

/** Center `text` in `width` cells. */
const padCenter = (text: string, width: number): string => {
  const pad = Math.max(0, width - displayWidth(text));
  const left = Math.floor(pad / 2);
  return " ".repeat(left) + text + " ".repeat(pad - left);
};

/** Align one line in its column. */
const alignCell = (text: string, width: number, align: Align): string => {
  if (align === "right") return padStart(text, width);
  if (align === "center") return padCenter(text, width);
  return padEnd(text, width);
};

/** Physical lines of a cell, wrapped when a limit is set. */
const cellLines = (text: string, max: number | undefined): string[] => {
  const lines = text.split("\n");
  if (max === undefined) return lines;
  return lines.flatMap((line) => (line.includes("\u001b") ? [line] : wrapText(line, max)));
};

/**
 * Render rows as aligned columns.
 *
 * @param options - Header, rows, alignment and spacing.
 */
export const table = (options: TableOptions): string => {
  const { head, rows } = options;
  const gap = options.gap ?? 2;
  const painter = options.painter ?? createPainter(false);
  const all = head === undefined ? rows : [head, ...rows];
  if (all.length === 0) return "";

  const columnCount = Math.max(...all.map((row) => row.length));
  const widths = Array.from({ length: columnCount }, (_, column) => {
    const max = maxWidthOf(options.maxWidth, column);
    return Math.max(
      0,
      ...all.map((row) =>
        Math.max(
          ...cellLines(row[column] ?? "", max).map((line) => displayWidth(line)),
          0,
        ),
      ),
    );
  });

  const renderRow = (row: readonly string[], bold: boolean): string => {
    const lines = widths.map((_, column) =>
      cellLines(row[column] ?? "", maxWidthOf(options.maxWidth, column)),
    );
    const height = Math.max(1, ...lines.map((cell) => cell.length));
    const rendered: string[] = [];

    for (let line = 0; line < height; line++) {
      const cells = widths.map((width, column) => {
        const text = lines[column]?.[line] ?? "";
        const padded = alignCell(text, width, options.align?.[column] ?? "left");
        // The last cell needs no padding. Trim before styling: after the ANSI
        // reset, `trimEnd` would no longer see the spaces it should remove.
        const cell = column === widths.length - 1 ? padded.trimEnd() : padded;
        return bold ? painter.bold(cell) : cell;
      });
      rendered.push(cells.join(" ".repeat(gap)).trimEnd());
    }

    return rendered.join("\n");
  };

  return [
    ...(head === undefined ? [] : [renderRow(head, true)]),
    ...rows.map((row) => renderRow(row, false)),
  ].join("\n");
};
