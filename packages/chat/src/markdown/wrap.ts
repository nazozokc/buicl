/**
 * Width-aware wrapping for styled runs.
 *
 * Markdown is tokenized into styled atoms elsewhere; this module only knows
 * how to split those runs into wrapping units, greedily pack them into lines
 * and paint each line. It breaks at spaces or between code points, which keeps
 * CJK text wrapping without a word boundary.
 */

import { displayWidth } from "@buicl/core";
import type { Painter } from "@buicl/core";
import { paintAtom, sameStyle } from "./style.ts";
import type { Style } from "./style.ts";

/** A styled text run accepted by the wrapping engine (structurally an atom). */
export interface StyledRun {
  readonly text: string;
  readonly style: Style;
}

/** One wrapping unit: a word/punctuation run or a collapsed space. */
export interface Unit {
  text: string;
  style: Style;
  space: boolean;
}

/** Split styled runs into wrapping units, collapsing ordinary whitespace. */
export const toUnits = (runs: readonly StyledRun[]): Unit[] => {
  const units: Unit[] = [];
  for (const atom of runs) {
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
export const hardSplit = (unit: Unit, width: number): Unit[] => {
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
export const trimLine = (line: Unit[]): Unit[] => {
  while (line.length > 0 && line[line.length - 1]?.space === true) line.pop();
  return line;
};

/**
 * Greedy-wrap styled units to `width` cells.
 *
 * @returns Lines, each a list of units whose visible width is at most `width`.
 */
export const wrapUnits = (units: readonly Unit[], width: number): Unit[][] => {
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
export const renderLine = (line: readonly Unit[], painter: Painter): string => {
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
