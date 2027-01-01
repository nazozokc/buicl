/**
 * Minimal status spinner bound to a caller-supplied `IO`.
 *
 * Animation is skipped on non-TTY streams so logs and pipes stay clean.
 */

import { createPainter } from "@buicl/core";
import type { IO, Painter } from "@buicl/core";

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
