/**
 * `@buicl/render` — small terminal renderers built on the core width helpers.
 *
 * The implementations are split by responsibility:
 *
 * - `table.ts`   — aligned, wrapping text tables
 * - `columns.ts` — multi-column list layout
 * - `logger.ts`  — levelled, scoped logger over an `IO`
 * - `spinner.ts` — TTY-aware status spinner
 *
 * Everything is pure except `logger` and `spinner`, which write through a
 * caller-supplied `IO`. No renderer touches `process`. This barrel keeps the
 * public API (and the `./render` API snapshot) unchanged.
 */

export { createPainter } from "@buicl/core";
export type { Painter } from "@buicl/core";

export { table } from "./table.ts";
export type { Align, TableOptions } from "./table.ts";

export { columns } from "./columns.ts";
export type { ColumnsOptions } from "./columns.ts";

export { logger } from "./logger.ts";
export type { Logger, LoggerOptions, LogLevel } from "./logger.ts";

export { spinner } from "./spinner.ts";
export type { Spinner, SpinnerOptions } from "./spinner.ts";
