/**
 * `@buicl/render` — small terminal renderers built on the core width helpers.
 *
 * Everything here is pure except `logger` and `spinner`, which write through a
 * caller-supplied `IO`. No renderer touches `process`.
 */

import { createPainter, displayWidth, padEnd } from "@buicl/core";
import type { IO, Painter } from "@buicl/core";

export { createPainter } from "@buicl/core";
export type { Painter } from "@buicl/core";

/** Pad on the left to a cell width, for right-aligned columns. */
const padStart = (text: string, width: number): string =>
  " ".repeat(Math.max(0, width - displayWidth(text))) + text;

/** Alignment of one table column. */
export type Align = "left" | "right";

/** A plain text table; widths are measured in terminal cells, not code units. */
export interface TableOptions {
  /** Optional header row, rendered bold. */
  readonly head?: readonly string[];
  readonly rows: readonly (readonly string[])[];
  /** Per-column alignment; defaults to left. */
  readonly align?: readonly Align[];
  /** Spaces between columns. Defaults to 2. */
  readonly gap?: number;
  readonly painter?: Painter;
}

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
  const widths = Array.from({ length: columnCount }, (_, column) =>
    Math.max(0, ...all.map((row) => displayWidth(row[column] ?? ""))),
  );

  const renderRow = (row: readonly string[], bold: boolean): string => {
    const cells = widths.map((width, column) => {
      const text = row[column] ?? "";
      const padded =
        (options.align?.[column] ?? "left") === "right" ? padStart(text, width) : padEnd(text, width);
      // The last cell needs no padding. Trim before styling: after the ANSI
      // reset, `trimEnd` would no longer see the spaces it should remove.
      const cell = column === widths.length - 1 ? padded.trimEnd() : padded;
      return bold ? painter.bold(cell) : cell;
    });
    return cells.join(" ".repeat(gap)).trimEnd();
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
  const lines: string[] = [];

  for (let index = 0; index < items.length; index += count) {
    const row = items.slice(index, index + count);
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
}

/** A levelled writer bound to one `IO`. */
export interface Logger {
  readonly level: LogLevel;
  debug(message: string): void;
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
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

  return {
    level,
    debug: (message) => {
      if (enabled("debug")) io.stdout(`${painter.dim("debug:")} ${message}\n`);
    },
    info: (message) => {
      if (enabled("info")) io.stdout(`${message}\n`);
    },
    warn: (message) => {
      if (enabled("warn")) io.stderr(`${painter.yellow("warning:")} ${message}\n`);
    },
    error: (message) => {
      if (enabled("error")) io.stderr(`${painter.red("error:")} ${message}\n`);
    },
  };
};

export interface SpinnerOptions {
  /** Animation frames. Defaults to a braille cycle. */
  readonly frames?: readonly string[];
  /** Milliseconds per frame. Defaults to 80. */
  readonly interval?: number;
  readonly painter?: Painter;
}

/** A minimal terminal spinner. */
export interface Spinner {
  start(text?: string): void;
  update(text: string): void;
  /** Stop and, when `text` is given, leave it on the line. */
  stop(text?: string): void;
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
  let timer: ReturnType<typeof setInterval> | undefined;

  const clear = (): void => {
    if (io.isTTY) io.stdout("\r\u001b[K");
  };

  const draw = (): void => {
    clear();
    io.stdout(`${painter.cyan(frames[frame % frames.length] ?? "")} ${text}`);
    frame++;
  };

  return {
    start: (next = "") => {
      text = next;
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
      if (timer !== undefined) {
        clearInterval(timer);
        timer = undefined;
        clear();
      }
      if (next !== undefined || text !== "") io.stdout(`${next ?? text}\n`);
      text = "";
    },
  };
};
