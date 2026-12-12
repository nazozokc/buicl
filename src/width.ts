/**
 * Terminal width arithmetic.
 *
 * `String.length` counts UTF-16 units, so `padEnd` misaligns every column that
 * contains Japanese text, combining marks or emoji. Help output is a table, so
 * the width has to be measured in cells instead.
 */

/* biome-ignore lint/suspicious/noControlCharactersInRegex: matching escapes is the point */
const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007]*(?:\u0007|\u001b\\)|\u001b[@-_]/g;

/** Remove ANSI escape sequences. */
export const stripAnsi = (text: string): string => text.replace(ANSI, "");

/**
 * Combining marks and zero-width formatting characters: they occupy no cell of
 * their own. Property escapes cover every script, so no table to maintain.
 */
const ZERO_WIDTH = /[\p{Mn}\p{Me}\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/u;

/**
 * East Asian Wide and Fullwidth ranges, plus the pictographs terminals draw
 * two cells wide. Deliberately a table rather than a dependency.
 */
const WIDE: readonly (readonly [number, number])[] = [
  [0x1100, 0x115f],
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
  [0x1f200, 0x1f2ff],
  [0x1f300, 0x1f64f],
  [0x1f680, 0x1f6ff],
  [0x1f900, 0x1f9ff],
  [0x1fa70, 0x1faff],
  [0x20000, 0x3fffd],
];

const isWide = (codePoint: number): boolean => {
  for (const [start, end] of WIDE) {
    if (codePoint < start) return false;
    if (codePoint <= end) return true;
  }
  return false;
};

/**
 * Width of a string in terminal cells.
 *
 * Escape sequences, combining marks, zero-width joiners and variation
 * selectors contribute nothing; wide characters contribute two.
 *
 * @param text - The text to measure.
 */
export const displayWidth = (text: string): number => {
  let width = 0;

  for (const character of stripAnsi(text)) {
    const codePoint = character.codePointAt(0);
    if (codePoint === undefined) continue;
    if (character === "\u200d") continue;
    // Emoji skin-tone modifiers combine with the preceding pictograph.
    if (codePoint >= 0x1f3fb && codePoint <= 0x1f3ff) continue;
    if (ZERO_WIDTH.test(character)) continue;
    width += isWide(codePoint) ? 2 : 1;
  }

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
