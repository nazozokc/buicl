/**
 * A small, zero-dependency Markdown renderer for chat transcripts.
 *
 * Supported subset: ATX headings, paragraphs (single newlines preserved),
 * unordered/ordered lists, fenced code blocks, block quotes, horizontal rules
 * and the inline spans `` `code` ``, `**bold**`, `*italic*` and
 * `[label](url)`.
 *
 * Inline markers are removed before wrapping, so width is measured on the
 * visible text. Wrapping works on styled atoms and breaks at spaces or between
 * code points, which keeps CJK text wrapping without a word boundary.
 */

import { createPainter, displayWidth, wrapText } from "@buicl/core";
import type { Painter } from "@buicl/core";
import { defaultTheme } from "./theme.ts";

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

interface Style {
  bold: boolean;
  italic: boolean;
  code: boolean;
  link: boolean;
  dim: boolean;
}

const PLAIN: Style = { bold: false, italic: false, code: false, link: false, dim: false };

interface Atom {
  text: string;
  style: Style;
}

const sameStyle = (a: Style, b: Style): boolean =>
  a.bold === b.bold &&
  a.italic === b.italic &&
  a.code === b.code &&
  a.link === b.link &&
  a.dim === b.dim;

/** Apply the active style to one visible run. */
const paintAtom = (text: string, style: Style, painter: Painter): string => {
  let out = text;
  if (style.code || style.link) out = painter.cyan(out);
  if (style.italic) out = painter.italic(out);
  if (style.bold) out = painter.bold(out);
  if (style.dim) out = painter.dim(out);
  return out;
};

const ESCAPABLE = /[\\`*_[\]()#+\-.!>]/;

/**
 * Tokenize one inline line into styled atoms.
 *
 * Bold/italic matches recurse into their content so a span can contain inline
 * code or a link. Code spans and links are atomic.
 */
const tokenize = (input: string, base: Style = PLAIN): Atom[] => {
  const atoms: Atom[] = [];
  let plain = "";
  const flush = (): void => {
    if (plain !== "") {
      atoms.push({ text: plain, style: { ...base } });
      plain = "";
    }
  };

  let index = 0;
  while (index < input.length) {
    const rest = input.slice(index);
    const char = input.charAt(index);
    const next = input.charAt(index + 1);

    if (char === "\\" && next !== "" && ESCAPABLE.test(next)) {
      plain += next;
      index += 2;
      continue;
    }

    const code = /^`([^`\n]+)`/.exec(rest);
    if (code !== null) {
      flush();
      atoms.push({ text: code[1] ?? "", style: { ...base, code: true } });
      index += code[0].length;
      continue;
    }

    const link = /^\[([^\]\n]+)\]\(([^)\s]+)\)/.exec(rest);
    if (link !== null) {
      flush();
      const label = link[1] ?? "";
      const url = link[2] ?? "";
      atoms.push(...tokenize(label, { ...base, link: true }));
      atoms.push({ text: ` (${url})`, style: { ...base, dim: true } });
      index += link[0].length;
      continue;
    }

    if (rest.startsWith("**")) {
      const close = rest.indexOf("**", 2);
      if (close > 2) {
        flush();
        atoms.push(...tokenize(rest.slice(2, close), { ...base, bold: true }));
        index += close + 2;
        continue;
      }
    }

    if (char === "*" && next !== "*") {
      const close = rest.indexOf("*", 1);
      if (close > 1 && rest.charAt(close + 1) !== "*") {
        flush();
        atoms.push(...tokenize(rest.slice(1, close), { ...base, italic: true }));
        index += close + 1;
        continue;
      }
    }

    plain += char;
    index += 1;
  }
  flush();
  return atoms;
};

/** One wrapping unit: a word/punctuation run or a collapsed space. */
interface Unit {
  text: string;
  style: Style;
  space: boolean;
}

/** Split atoms into wrapping units, collapsing ordinary whitespace. */
const toUnits = (atoms: readonly Atom[]): Unit[] => {
  const units: Unit[] = [];
  for (const atom of atoms) {
    if (atom.style.code) {
      // Code keeps its exact spacing; only split into space/non-space runs.
      for (const part of atom.text.split(/(\s+)/)) {
        if (part === "") continue;
        units.push({ text: part, style: atom.style, space: /^\s+$/.test(part) });
      }
      continue;
    }
    for (const part of atom.text.split(/(\s+)/)) {
      if (part === "") continue;
      if (/^\s+$/.test(part)) {
        const last = units[units.length - 1];
        if (last !== undefined && last.space) continue;
        units.push({ text: " ", style: atom.style, space: true });
      } else {
        units.push({ text: part, style: atom.style, space: false });
      }
    }
  }
  return units;
};

/** Split a word longer than `width` into code-point chunks that fit. */
const hardSplit = (unit: Unit, width: number): Unit[] => {
  const chunks: Unit[] = [];
  let text = "";
  let used = 0;
  for (const point of unit.text) {
    const w = displayWidth(point);
    if (text !== "" && used + w > width) {
      chunks.push({ text, style: unit.style, space: false });
      text = point;
      used = w;
    } else {
      text += point;
      used += w;
    }
  }
  if (text !== "") chunks.push({ text, style: unit.style, space: false });
  return chunks;
};

/** Drop trailing space units from a line. */
const trimLine = (line: Unit[]): Unit[] => {
  while (line.length > 0 && line[line.length - 1]?.space === true) line.pop();
  return line;
};

/**
 * Greedy-wrap styled units to `width` cells.
 *
 * @returns Lines, each a list of units whose visible width is at most `width`.
 */
const wrapUnits = (units: readonly Unit[], width: number): Unit[][] => {
  const maxWidth = Math.max(1, width);
  const lines: Unit[][] = [];
  let line: Unit[] = [];
  let used = 0;

  const breakLine = (): void => {
    lines.push(trimLine(line));
    line = [];
    used = 0;
  };

  for (const unit of units) {
    const w = displayWidth(unit.text);

    if (unit.space) {
      if (line.length === 0) continue;
      if (used + w > maxWidth) {
        breakLine();
        continue;
      }
      line.push(unit);
      used += w;
      continue;
    }

    if (used + w <= maxWidth) {
      line.push(unit);
      used += w;
      continue;
    }

    if (line.length > 0) breakLine();

    if (w > maxWidth) {
      const chunks = hardSplit(unit, maxWidth);
      for (const [index, chunk] of chunks.entries()) {
        if (index === chunks.length - 1) {
          line = [chunk];
          used = displayWidth(chunk.text);
        } else {
          lines.push([chunk]);
        }
      }
      continue;
    }

    line.push(unit);
    used = w;
  }

  if (line.length > 0) lines.push(trimLine(line));
  return lines;
};

/** Render wrapped units back to a styled string, merging equal styles. */
const renderLine = (line: readonly Unit[], painter: Painter): string => {
  let out = "";
  let current: Style | undefined;
  let buffer = "";

  const flush = (): void => {
    if (buffer === "") return;
    out += current === undefined ? buffer : paintAtom(buffer, current, painter);
    buffer = "";
  };

  for (const unit of line) {
    if (current !== undefined && !sameStyle(current, unit.style)) {
      flush();
      current = unit.style;
    } else if (current === undefined) {
      current = unit.style;
    }
    buffer += unit.text;
  }
  flush();
  return out;
};

/** Render one inline markdown line, wrapped to `width`. */
export const renderInline = (text: string, width: number, painter: Painter): string[] => {
  const atoms = tokenize(text);
  const units = toUnits(atoms);
  if (units.length === 0) return [""];
  return wrapUnits(units, width).map((line) => renderLine(line, painter));
};

const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const HR = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
const UNORDERED = /^(\s*)[-*+]\s+(.*)$/;
const ORDERED = /^(\s*)(\d+)[.)]\s+(.*)$/;
const QUOTE = /^\s*>\s?(.*)$/;
const FENCE = /^\s*```(.*)$/;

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

/** Plain-text wrap reused for code lines (no inline markers). */
const wrapPlain = (text: string, width: number): string[] => wrapText(text, width);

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
