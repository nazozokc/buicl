/**
 * Inline Markdown tokenizer and single-line renderer.
 *
 * Bold/italic matches recurse into their content so a span can contain inline
 * code or a link. Code spans and links are atomic. Markers are removed before
 * wrapping, so width is measured on the visible text.
 */

import type { Painter } from "@buicl/core";
import { PLAIN } from "./style.ts";
import type { Style } from "./style.ts";
import { renderLine, toUnits, wrapUnits } from "./wrap.ts";

/** One styled visible run produced by the inline tokenizer. */
export interface Atom {
  text: string;
  style: Style;
}

const ESCAPABLE = /[\\`*_[\]()#+\-.!>]/;

/**
 * Tokenize one inline line into styled atoms.
 *
 * Bold/italic matches recurse into their content so a span can contain inline
 * code or a link. Code spans and links are atomic.
 */
export const tokenize = (input: string, base: Style = PLAIN): Atom[] => {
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

/** Render one inline markdown line, wrapped to `width`. */
export const renderInline = (text: string, width: number, painter: Painter): string[] => {
  const atoms = tokenize(text);
  const units = toUnits(atoms);
  if (units.length === 0) return [""];
  return wrapUnits(units, width).map((line) => renderLine(line, painter));
};
