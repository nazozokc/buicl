/**
 * Inline style flags and their ANSI application.
 *
 * The tokenizer records which spans are bold/italic/code/link/dim and the
 * wrapping engine merges equal styles before painting a row.
 */

import type { Painter } from "@buicl/core";

/** Active inline style flags carried by an atom or wrapping unit. */
export interface Style {
  bold: boolean;
  italic: boolean;
  code: boolean;
  link: boolean;
  dim: boolean;
}

/** No active inline style. */
export const PLAIN: Style = { bold: false, italic: false, code: false, link: false, dim: false };

/** Whether two styles produce the same painted output. */
export const sameStyle = (a: Style, b: Style): boolean =>
  a.bold === b.bold &&
  a.italic === b.italic &&
  a.code === b.code &&
  a.link === b.link &&
  a.dim === b.dim;

/** Apply the active style to one visible run. */
export const paintAtom = (text: string, style: Style, painter: Painter): string => {
  let out = text;
  if (style.code || style.link) out = painter.cyan(out);
  if (style.italic) out = painter.italic(out);
  if (style.bold) out = painter.bold(out);
  if (style.dim) out = painter.dim(out);
  return out;
};
