/**
 * `@buicl/render` — small terminal renderers built on the core width helpers.
 *
 * Everything here is pure except `logger` and `spinner`, which write through a
 * caller-supplied `IO`. No renderer touches `process`.
 */

import { createPainter, displayWidth, padEnd, wrapText } from "@buicl/core";
import type { IO, Painter } from "@buicl/core";

export { createPainter } from "@buicl/core";
export type { Painter } from "@buicl/core";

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

/** Severity of a log line. `silent` disables output. */
export type LogLevel = "debug" | "info" | "warn" | "error" | "silent";

const LEVELS: Readonly<Record<LogLevel, number>> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  silent: 100,
};

export interface LoggerOptions {
  /** Minimum level to print. Defaults to `info`. */
  readonly level?: LogLevel;
  readonly painter?: Painter;
  /** Prefix every line with this scope, e.g. a module name. */
  readonly scope?: string;
  /** Prefix every line with an ISO timestamp. */
  readonly timestamps?: boolean;
}

/** A levelled writer bound to one `IO`. */
export interface Logger {
  readonly level: LogLevel;
  debug(message: string): void;
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
  /** A logger that appends `scope` to this one's scope. */
  child(scope: string): Logger;
}

/**
 * Build a levelled logger.
 *
 * `debug` and `info` go to stdout; `warn` and `error` go to stderr.
 *
 * @param io - Output streams.
 * @param options - Minimum level and styling.
 */
export const logger = (io: IO, options: LoggerOptions = {}): Logger => {
  const level = options.level ?? "info";
  const painter = options.painter ?? createPainter(false);
  const enabled = (candidate: LogLevel): boolean =>
    level !== "silent" && LEVELS[candidate] >= LEVELS[level];

  const build = (scope: string | undefined): Logger => {
    const prefix = (): string => {
      const parts: string[] = [];
      if (options.timestamps === true) parts.push(new Date().toISOString());
      if (scope !== undefined && scope !== "") parts.push(`[${scope}]`);
      return parts.length === 0 ? "" : `${parts.join(" ")} `;
    };

    return {
      level,
      debug: (message) => {
        if (enabled("debug")) io.stdout(`${prefix()}${painter.dim("debug:")} ${message}\n`);
      },
      info: (message) => {
        if (enabled("info")) io.stdout(`${prefix()}${message}\n`);
      },
      warn: (message) => {
        if (enabled("warn")) io.stderr(`${prefix()}${painter.yellow("warning:")} ${message}\n`);
      },
      error: (message) => {
        if (enabled("error")) io.stderr(`${prefix()}${painter.red("error:")} ${message}\n`);
      },
      child: (nested) =>
        build(scope === undefined || scope === "" ? nested : `${scope}.${nested}`),
    };
  };

  return build(options.scope);
};

export interface SpinnerOptions {
  /** Animation frames. Defaults to a braille cycle. */
  readonly frames?: readonly string[];
  /** Milliseconds per frame. Defaults to 80. */
  readonly interval?: number;
  /** Append the elapsed time to the final line. Defaults to false. */
  readonly elapsed?: boolean;
  readonly painter?: Painter;
}

/** A minimal terminal spinner. */
export interface Spinner {
  start(text?: string): void;
  update(text: string): void;
  /** Stop and, when `text` is given, leave it on the line. */
  stop(text?: string): void;
  /** Stop with a success mark. */
  succeed(text?: string): void;
  /** Stop with a failure mark. */
  fail(text?: string): void;
  /** Stop with a warning mark. */
  warn(text?: string): void;
}

/**
 * Animate a short status line while work runs.
 *
 * On a non-TTY the animation is skipped: `start`/`update` print nothing and
 * `stop` prints the final text, so logs and pipes stay clean.
 *
 * @param io - Output stream.
 * @param options - Frames, timing and styling.
 */
export const spinner = (io: IO, options: SpinnerOptions = {}): Spinner => {
  const frames = options.frames ?? ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
  const interval = options.interval ?? 80;
  const painter = options.painter ?? createPainter(false);
  let text = "";
  let frame = 0;
  let startedAt = 0;
  let timer: ReturnType<typeof setInterval> | undefined;

  const clear = (): void => {
    if (io.isTTY) io.stdout("\r\u001b[K");
  };

  const draw = (): void => {
    clear();
    io.stdout(`${painter.cyan(frames[frame % frames.length] ?? "")} ${text}`);
    frame++;
  };

  const elapsed = (): string => {
    if (options.elapsed !== true || startedAt === 0) return "";
    return ` (${((Date.now() - startedAt) / 1000).toFixed(1)}s)`;
  };

  const halt = (): void => {
    if (timer === undefined) return;
    clearInterval(timer);
    timer = undefined;
    clear();
  };

  const finish = (
    mark: string,
    style: (line: string) => string,
    next: string | undefined,
  ): void => {
    halt();
    const label = next ?? text;
    io.stdout(`${style(mark)}${label === "" ? "" : ` ${label}`}${elapsed()}\n`);
    text = "";
    startedAt = 0;
  };

  return {
    start: (next = "") => {
      text = next;
      startedAt = Date.now();
      if (!io.isTTY || timer !== undefined) return;
      draw();
      timer = setInterval(draw, interval);
      timer.unref?.();
    },
    update: (next) => {
      text = next;
      if (timer !== undefined) draw();
    },
    stop: (next) => {
      halt();
      if (next !== undefined || text !== "") io.stdout(`${next ?? text}\n`);
      text = "";
      startedAt = 0;
    },
    succeed: (next) => finish("✔", painter.green, next),
    fail: (next) => finish("✖", painter.red, next),
    warn: (next) => finish("⚠", painter.yellow, next),
  };
};
