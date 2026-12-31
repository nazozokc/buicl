/**
 * Terminal width arithmetic.
 *
 * `String.length` counts UTF-16 units, so `padEnd` misaligns every column that
 * contains Japanese text, combining marks or emoji. Help output is a table, so
 * the width has to be measured in cells instead.
 */

/* eslint-disable-next-line no-control-regex -- matching escapes is the point */
const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007]*(?:\u0007|\u001b\\)|\u001b[@-_]/g;

/** Remove ANSI escape sequences. */
export const stripAnsi = (text: string): string =>
  // `String#replace` is not free even when nothing matches; the escape check is.
  text.includes("\u001b") ? text.replace(ANSI, "") : text;

/**
 * Printable ASCII: every character is one cell, so its width is its length and
 * grapheme segmentation adds nothing.
 */
const ASCII_PRINTABLE = /^[\x20-\x7e]*$/;

/**
 * Combining marks and zero-width formatting characters: they occupy no cell of
 * their own. Property escapes cover every script, so no table to maintain.
 *
 * Hangul medial/final jamo are included: they extend the preceding syllable,
 * so a decomposed syllable measures like a composed one.
 */
const ZERO_WIDTH =
  /[\p{Mn}\p{Me}\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff\u1160-\u11ff\u{d7b0}-\u{d7ff}]/u;

/**
 * East Asian Wide and Fullwidth ranges, plus the pictographs terminals draw
 * two cells wide. Deliberately a table rather than a dependency.
 */
const WIDE: readonly (readonly [number, number])[] = [
  [0x1100, 0x115f],
  [0x231a, 0x231b],
  [0x23e9, 0x23ec],
  [0x23f0, 0x23f0],
  [0x23f3, 0x23f3],
  [0x25fd, 0x25fe],
  [0x2614, 0x2615],
  [0x2648, 0x2653],
  [0x267f, 0x267f],
  [0x2693, 0x2693],
  [0x26a1, 0x26a1],
  [0x26aa, 0x26ab],
  [0x26bd, 0x26be],
  [0x26c4, 0x26c5],
  [0x26ce, 0x26ce],
  [0x26d4, 0x26d4],
  [0x26ea, 0x26ea],
  [0x26f2, 0x26f3],
  [0x26f5, 0x26f5],
  [0x26fa, 0x26fa],
  [0x26fd, 0x26fd],
  [0x2705, 0x2705],
  [0x270a, 0x270b],
  [0x2728, 0x2728],
  [0x274c, 0x274c],
  [0x274e, 0x274e],
  [0x2753, 0x2755],
  [0x2757, 0x2757],
  [0x2795, 0x2797],
  [0x27b0, 0x27b0],
  [0x27bf, 0x27bf],
  [0x2b1b, 0x2b1c],
  [0x2b50, 0x2b50],
  [0x2b55, 0x2b55],
  [0x2e80, 0x303e],
  [0x3041, 0x33ff],
  [0x3400, 0x4dbf],
  [0x4e00, 0x9fff],
  [0xa000, 0xa4cf],
  [0xa960, 0xa97f],
  [0xac00, 0xd7a3],
  [0xf900, 0xfaff],
  [0xfe10, 0xfe19],
  [0xfe30, 0xfe6f],
  [0xff00, 0xff60],
  [0xffe0, 0xffe6],
  [0x1f004, 0x1f004],
  [0x1f0cf, 0x1f0cf],
  [0x1f18e, 0x1f18e],
  [0x1f191, 0x1f19a],
  [0x1f1e6, 0x1f1ff],
  [0x1f200, 0x1f2ff],
  [0x1f300, 0x1f64f],
  [0x1f680, 0x1f6ff],
  [0x1f7e0, 0x1f7eb],
  [0x1f900, 0x1f9ff],
  [0x1fa70, 0x1faff],
  [0x20000, 0x3fffd],
];

let segmenterInstance: Intl.Segmenter | undefined;

/**
 * The grapheme segmenter, built on first use.
 *
 * Constructing it costs milliseconds, and pure parsing never needs it, so a
 * CLI that only parses arguments must not pay for it at import time.
 */
const segmenter = (): Intl.Segmenter =>
  (segmenterInstance ??= new Intl.Segmenter(undefined, { granularity: "grapheme" }));

/** Grapheme clusters of `text`, for the non-ASCII paths. */
function* segmentsOf(text: string): Generator<string> {
  for (const { segment } of segmenter().segment(text)) yield segment;
}

const isWide = (codePoint: number): boolean => {
  // `WIDE` is sorted and disjoint, so binary search beats scanning it for every
  // code point of every non-ASCII string.
  let low = 0;
  let high = WIDE.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const range = WIDE[middle];
    if (range === undefined) return false;
    if (codePoint < range[0]) high = middle - 1;
    else if (codePoint > range[1]) low = middle + 1;
    else return true;
  }
  return false;
};

const isRegionalIndicator = (codePoint: number): boolean =>
  codePoint >= 0x1f1e6 && codePoint <= 0x1f1ff;

const isSkinTone = (codePoint: number): boolean => codePoint >= 0x1f3fb && codePoint <= 0x1f3ff;

/** Code points that make a joined cluster an emoji rather than a script conjunct. */
const isEmojiBase = (codePoint: number): boolean =>
  codePoint >= 0x1f000 && codePoint <= 0x1faff;

/**
 * Width of one grapheme cluster, in cells.
 *
 * Emoji are measured per cluster rather than per code point: a family joined by
 * zero-width joiners and a regional-indicator flag are each one two-cell glyph,
 * not the sum of their parts.
 */
const clusterWidth = (cluster: string): number => {
  const visible: number[] = [];
  for (const character of cluster) {
    const codePoint = character.codePointAt(0);
    if (codePoint === undefined) continue;
    if (character === "\u200d" || isSkinTone(codePoint)) continue;
    if (ZERO_WIDTH.test(character)) continue;
    visible.push(codePoint);
  }

  if (visible.length === 0) return 0;

  const first = visible[0];
  if (first !== undefined && isRegionalIndicator(first)) return 2;

  // A joiner only makes the cluster one glyph; how wide that glyph is depends
  // on what was joined. An emoji family is two cells, while an Indic conjunct
  // stays one cell wide.
  if (cluster.includes("\u200d")) {
    if (cluster.includes("\ufe0f") || visible.some(isEmojiBase)) return 2;
    return first !== undefined && isWide(first) ? 2 : 1;
  }
  if (cluster.includes("\ufe0f")) return 2;

  let width = 0;
  for (const codePoint of visible) width += isWide(codePoint) ? 2 : 1;
  return width;
};

/**
 * Width of a string in terminal cells.
 *
 * Escape sequences, combining marks, zero-width joiners and variation
 * selectors contribute nothing; wide characters and emoji contribute two.
 *
 * @param text - The text to measure.
 */
export const displayWidth = (text: string): number => {
  const plain = stripAnsi(text);
  // ASCII is one cell per code unit, so segmentation would only add overhead.
  if (ASCII_PRINTABLE.test(plain)) return plain.length;

  let width = 0;
  for (const { segment } of segmenter().segment(plain)) width += clusterWidth(segment);
  return width;
};

/**
 * Pad to a cell width, never truncating.
 *
 * @param text - Text to pad; escape sequences are measured but not counted.
 * @param width - Target width in cells.
 */
export const padEnd = (text: string, width: number): string =>
  text + " ".repeat(Math.max(0, width - displayWidth(text)));

/**
 * Wrap text to a cell width.
 *
 * Breaks at spaces when possible and between graphemes otherwise, so Japanese
 * text without spaces still wraps. Existing newlines are preserved. Lines come
 * back without indentation; the caller adds any hanging indent.
 *
 * @param text - The text to wrap.
 * @param width - Maximum line width in cells.
 */
export const wrapText = (text: string, width: number): string[] => {
  if (width < 1) return text.split("\n");

  const lines: string[] = [];

  for (const paragraph of text.split("\n")) {
    // ASCII is one cell per code unit: a paragraph that already fits cannot
    // wrap, and the loop below needs no segmenter, regex or width measurement.
    if (ASCII_PRINTABLE.test(paragraph)) {
      if (paragraph.length <= width) {
        lines.push(paragraph);
        continue;
      }

      let line = "";
      let lineWidth = 0;
      let lastSpace = -1;
      for (let index = 0; index < paragraph.length; index++) {
        const char = paragraph.charAt(index);
        if (line !== "" && lineWidth + 1 > width) {
          // A space that does not fit terminates a full line: emit it whole
          // and drop the space instead of re-breaking at an earlier separator.
          if (char === " ") {
            lines.push(line);
            line = "";
            lineWidth = 0;
            lastSpace = -1;
            continue;
          }
          if (lastSpace > 0) {
            lines.push(line.slice(0, lastSpace));
            line = line.slice(lastSpace + 1);
            lineWidth = line.length;
            lastSpace = line.lastIndexOf(" ");
          } else {
            lines.push(line);
            line = "";
            lineWidth = 0;
            lastSpace = -1;
          }
        }

        if (char === " ") lastSpace = line.length;
        line += char;
        lineWidth++;
      }
      lines.push(line);
      continue;
    }

    let line = "";
    let lineWidth = 0;
    let lastSpace = -1;

    for (const segment of segmentsOf(paragraph)) {
      const segmentWidth = clusterWidth(segment);

      if (line !== "" && lineWidth + segmentWidth > width) {
        // See the ASCII path: a separator that overflows ends the full line
        // before it; keep that line whole and consume the separator.
        if (segment === " ") {
          lines.push(line);
          line = "";
          lineWidth = 0;
          lastSpace = -1;
          continue;
        }
        if (lastSpace > 0) {
          lines.push(line.slice(0, lastSpace));
          const rest = line.slice(lastSpace + 1);
          line = rest;
          lineWidth = displayWidth(rest);
          lastSpace = rest.lastIndexOf(" ");
        } else {
          lines.push(line);
          line = "";
          lineWidth = 0;
          lastSpace = -1;
        }
      }

      if (segment === " ") lastSpace = line.length;
      line += segment;
      lineWidth += segmentWidth;
    }

    lines.push(line);
  }

  return lines;
};
