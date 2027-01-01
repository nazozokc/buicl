/**
 * Block-level Markdown parser and renderer.
 *
 * Supports ATX headings, paragraphs (single newlines preserved), unordered and
 * ordered lists, fenced code blocks, block quotes and horizontal rules. Inline
 * spans are delegated to {@link renderInline}; this module owns the document
 * structure and the per-block indentation/bars.
 */

import { createPainter, displayWidth, wrapText } from "@buicl/core";
import type { Painter } from "@buicl/core";
import { defaultTheme } from "../theme.ts";
import { renderInline } from "./inline.ts";

/** Options for {@link renderMarkdown}. */
export interface MarkdownOptions {
  /** Content width in cells (before any outer indent). Defaults to 80. */
  readonly width?: number;
  /** Palette; a disabled painter keeps output plain. */
  readonly painter?: Painter;
  /** Code/quote bar glyphs. */
  readonly codeBar?: string;
  readonly quoteBar?: string;
  readonly bullet?: string;
}

const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const HR = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
const UNORDERED = /^(\s*)[-*+]\s+(.*)$/;
const ORDERED = /^(\s*)(\d+)[.)]\s+(.*)$/;
const QUOTE = /^\s*>\s?(.*)$/;
const FENCE = /^\s*```(.*)$/;

/** Plain-text wrap reused for code lines (no inline markers). */
const wrapPlain = (text: string, width: number): string[] => wrapText(text, width);

/** Render a fenced code block, wrapping long lines with a hanging bar. */
const renderCode = (
  code: readonly string[],
  width: number,
  painter: Painter,
  bar: string,
  lang: string,
): string[] => {
  const prefix = `${bar} `;
  const innerWidth = Math.max(1, width - prefix.length);
  const lines: string[] = [];
  if (lang.trim() !== "") lines.push(painter.dim(lang.trim()));
  for (const source of code) {
    const wrapped = source === "" ? [""] : wrapPlain(source, innerWidth);
    for (const piece of wrapped) lines.push(painter.dim(bar) + ` ${piece}`);
  }
  return lines;
};

/**
 * Render markdown `source` to terminal lines of at most `width` cells.
 *
 * @param source - Markdown text.
 * @param options - Width, palette and glyph overrides.
 */
export const renderMarkdown = (source: string, options: MarkdownOptions = {}): string => {
  const width = options.width ?? 80;
  const painter = options.painter ?? createPainter(false);
  const codeBar = options.codeBar ?? defaultTheme.codeBar;
  const quoteBar = options.quoteBar ?? defaultTheme.quoteBar;
  const bullet = options.bullet ?? defaultTheme.bullet;
  const contentWidth = Math.max(1, width);

  const sourceLines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: string[][] = [];
  let index = 0;

  while (index < sourceLines.length) {
    const line = sourceLines[index] ?? "";

    if (line.trim() === "") {
      index += 1;
      continue;
    }

    const fence = FENCE.exec(line);
    if (fence !== null) {
      const lang = fence[1] ?? "";
      const code: string[] = [];
      index += 1;
      while (index < sourceLines.length) {
        const current = sourceLines[index] ?? "";
        if (/^\s*```\s*$/.test(current)) {
          index += 1;
          break;
        }
        code.push(current);
        index += 1;
      }
      blocks.push(renderCode(code, contentWidth, painter, codeBar, lang));
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading !== null) {
      const level = heading[1]?.length ?? 1;
      const body = heading[2] ?? "";
      const rendered = renderInline(body, contentWidth, painter).map((row) =>
        level <= 2 ? painter.bold(row) : row,
      );
      blocks.push(rendered);
      index += 1;
      continue;
    }

    if (HR.test(line)) {
      blocks.push([painter.dim("─".repeat(contentWidth))]);
      index += 1;
      continue;
    }

    if (QUOTE.test(line)) {
      const quoted: string[] = [];
      while (index < sourceLines.length) {
        const current = sourceLines[index] ?? "";
        const match = QUOTE.exec(current);
        if (match === null) break;
        quoted.push(match[1] ?? "");
        index += 1;
      }
      const prefix = `${quoteBar} `;
      const innerWidth = Math.max(1, contentWidth - prefix.length);
      const rows = quoted.flatMap((q) => renderInline(q, innerWidth, painter));
      blocks.push(rows.map((row) => painter.dim(quoteBar) + ` ${row}`));
      continue;
    }

    if (UNORDERED.test(line) || ORDERED.test(line)) {
      const items: string[] = [];
      while (index < sourceLines.length) {
        const current = sourceLines[index] ?? "";
        const unordered = UNORDERED.exec(current);
        const ordered = ORDERED.exec(current);
        if (unordered === null && ordered === null) break;

        const indentSpaces = unordered?.[1] ?? ordered?.[1] ?? "";
        const nesting = Math.floor(indentSpaces.length / 2);
        const marker =
          unordered !== null
            ? `${"  ".repeat(nesting)}${bullet}`
            : `${"  ".repeat(nesting)}${ordered?.[2] ?? "1"}.`;
        const body = unordered?.[2] ?? ordered?.[3] ?? "";
        const markerWidth = displayWidth(marker) + 1;
        const innerWidth = Math.max(1, contentWidth - markerWidth);
        const rows = renderInline(body, innerWidth, painter);
        rows.forEach((row, at) => {
          items.push(at === 0 ? `${marker} ${row}` : `${" ".repeat(markerWidth)}${row}`);
        });
        index += 1;
      }
      blocks.push(items);
      continue;
    }

    // Paragraph: keep consecutive plain source lines together, preserving the
    // single newlines the author wrote.
    const paragraph: string[] = [];
    while (index < sourceLines.length) {
      const current = sourceLines[index] ?? "";
      if (
        current.trim() === "" ||
        FENCE.test(current) ||
        HEADING.test(current) ||
        HR.test(current) ||
        QUOTE.test(current) ||
        UNORDERED.test(current) ||
        ORDERED.test(current)
      ) {
        break;
      }
      paragraph.push(current);
      index += 1;
    }
    const rows = paragraph.flatMap((p) => renderInline(p, contentWidth, painter));
    blocks.push(rows);
  }

  return blocks
    .filter((block) => block.length > 0)
    .map((block) => block.join("\n"))
    .join("\n\n");
};
