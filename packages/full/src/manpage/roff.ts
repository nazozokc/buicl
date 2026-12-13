/**
 * Roff syntax primitives.
 *
 * Only escaping and font changes live here; document structure belongs to
 * `manpage.ts`, so a section can be read without roff noise.
 */

/** Quote a field for a roff macro line, flattening newlines. */
export const quote = (text: string): string =>
  `"${text
    .replace(/[\r\n]+/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/"/g, "\\(dq")}"`;

/** Escape text for roff: backslashes, line-leading control characters, hyphens. */
export const escapeText = (text: string): string =>
  text
    .replace(/\\/g, "\\e")
    .replace(/(^|\n)([.'])/g, "$1\\&$2")
    .replace(/-/g, "\\-");

/** Bold text. */
export const bold = (text: string): string => `\\fB${text}\\fP`;

/** Italic text. */
export const italic = (text: string): string => `\\fI${text}\\fP`;

/** Escape a literal flag such as `--dry-run`. */
export const flag = (text: string): string => text.replace(/-/g, "\\-");
