/**
 * Levelled logger writing through a caller-supplied `IO`.
 *
 * `debug`/`info` go to stdout and `warn`/`error` to stderr; loggers can be
 * scoped and nested with `child`.
 */

import { createPainter } from "@buicl/core";
import type { IO, Painter } from "@buicl/core";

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
