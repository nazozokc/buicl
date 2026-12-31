/**
 * Pure renderers for the conversation transcript and composer.
 *
 * Every function returns a string without a trailing newline; the session adds
 * the newline and counts physical lines for cursor-based redraws. Output with
 * a disabled painter contains no ANSI escapes, which is what the Rust parity
 * cases compare.
 */

import { createPainter, displayWidth, wrapText } from "@buicl/core";
import type { Painter } from "@buicl/core";
import { renderMarkdown } from "./markdown.ts";
import { resolveTheme } from "./theme.ts";
import type {
  ChatItem,
  ChatTheme,
  RenderOptions,
  SlashCommand,
} from "./types.ts";

interface Ctx {
  readonly width: number;
  readonly painter: Painter;
  readonly theme: ChatTheme;
  readonly frame: number;
}

/** Resolve width, palette and theme once per render call. */
const context = (options: RenderOptions = {}): Ctx => ({
  width: options.width ?? 80,
  painter: options.painter ?? createPainter(false),
  theme: resolveTheme(options.theme),
  frame: options.frame ?? 0,
});

/** Truncate `text` to at most `max` cells, adding an ellipsis when cut. */
export const truncate = (text: string, max: number): string => {
  if (max <= 0) return "";
  if (displayWidth(text) <= max) return text;
  let out = "";
  let used = 0;
  for (const char of text) {
    const width = displayWidth(char);
    if (used + width + 1 > max) break;
    out += char;
    used += width;
  }
  return `${out}…`;
};

/** Keep only the last `max` physical lines of a rendered block. */
export const tailLines = (text: string, max: number): string => {
  if (max <= 0 || text === "") return "";
  const lines = text.split("\n");
  return lines.length > max ? lines.slice(lines.length - max).join("\n") : text;
};

/** Indent every non-empty line by `spaces` cells. */
const indentBlock = (text: string, spaces: number): string => {
  if (spaces === 0) return text;
  const pad = " ".repeat(spaces);
  return text
    .split("\n")
    .map((line) => (line === "" ? "" : pad + line))
    .join("\n");
};

/** Render a user message: a coloured glyph and wrapped literal text. */
const renderUser = (item: Extract<ChatItem, { kind: "user" }>, ctx: Ctx): string => {
  const glyphWidth = displayWidth(ctx.theme.userGlyph) + 1;
  const width = Math.max(1, ctx.width - glyphWidth);
  const lines = wrapText(item.text, width);
  return lines
    .map((line, at) =>
      at === 0
        ? `${ctx.painter.cyan(ctx.theme.userGlyph)} ${line}`
        : `${" ".repeat(glyphWidth)}${line}`,
    )
    .join("\n");
};

/** Render assistant markdown, indented under the conversation column. */
const renderAssistant = (
  item: Extract<ChatItem, { kind: "assistant" }>,
  ctx: Ctx,
): string => {
  const indent = ctx.theme.indent;
  const contentWidth = Math.max(1, ctx.width - indent);
  const streaming = item.status === "streaming";
  const bodyWidth = streaming ? Math.max(1, contentWidth - 1) : contentWidth;

  if (item.text === "") {
    return `${" ".repeat(indent)}${ctx.theme.cursorGlyph}`;
  }

  const markdown = renderMarkdown(item.text, {
    width: bodyWidth,
    painter: ctx.painter,
    codeBar: ctx.theme.codeBar,
    quoteBar: ctx.theme.quoteBar,
    bullet: ctx.theme.bullet,
  });
  const indented = indentBlock(markdown, indent);
  if (!streaming) return indented;

  const lines = indented.split("\n");
  const last = lines[lines.length - 1] ?? "";
  lines[lines.length - 1] = last + ctx.theme.cursorGlyph;
  return lines.join("\n");
};

/** Render a tool call as a compact card with a capped result body. */
const renderTool = (item: Extract<ChatItem, { kind: "tool" }>, ctx: Ctx): string => {
  const indent = ctx.theme.indent;
  const base = " ".repeat(indent);
  const headerPrefix = `${base}${ctx.theme.toolGlyph} `;
  const name = ctx.painter.bold(item.name);

  const headerWidth =
    displayWidth(base) + displayWidth(ctx.theme.toolGlyph) + 1 + displayWidth(item.name);
  const args = item.argsText ?? "";
  const argsRoom = ctx.width - headerWidth - 1;
  const argsPart = args !== "" && argsRoom >= 4 ? ` ${ctx.painter.dim(truncate(args, argsRoom))}` : "";
  const header = `${headerPrefix}${name}${argsPart}`;

  const bodyIndent = indent + 2;
  const bodyPad = " ".repeat(bodyIndent);
  const lines = [header];

  if (item.status === "running") {
    const frame = ctx.theme.frames[ctx.frame % ctx.theme.frames.length] ?? "";
    lines.push(`${bodyPad}${ctx.painter.cyan(frame)} ${ctx.painter.dim("running")}`);
    return lines.join("\n");
  }

  const ok = item.status === "done";
  const glyph = ok ? ctx.theme.okGlyph : ctx.theme.errorGlyph;
  const paintedGlyph = ok ? ctx.painter.green(glyph) : ctx.painter.red(glyph);
  const result = item.resultText ?? "";

  if (result.trim() === "") {
    lines.push(
      `${bodyPad}${paintedGlyph} ${ctx.painter.dim(ok ? "done" : "failed")}`,
    );
    return lines.join("\n");
  }

  const contentPrefixWidth = bodyIndent + displayWidth(glyph) + 1;
  const resultWidth = Math.max(1, ctx.width - contentPrefixWidth);
  const rawLines = result.replace(/\r\n?/g, "\n").split("\n");
  const wrapped = rawLines.flatMap((line) => wrapText(line, resultWidth));
  const cap = ctx.theme.toolResultLines;
  const hidden = wrapped.length - cap;
  const visible = hidden > 0 ? wrapped.slice(0, cap) : wrapped;
  const continuation = " ".repeat(contentPrefixWidth);

  visible.forEach((line, at) => {
    lines.push(at === 0 ? `${bodyPad}${paintedGlyph} ${line}` : `${continuation}${line}`);
  });
  if (hidden > 0) {
    lines.push(`${continuation}${ctx.painter.dim(`… ${hidden} more line${hidden === 1 ? "" : "s"}`)}`);
  }
  return lines.join("\n");
};

/** Render a system notice. */
const renderSystem = (item: Extract<ChatItem, { kind: "system" }>, ctx: Ctx): string => {
  const indent = ctx.theme.indent;
  const glyph = item.tone === "error" ? ctx.painter.red(ctx.theme.noticeGlyph) : ctx.painter.yellow(ctx.theme.noticeGlyph);
  const prefix = `${" ".repeat(indent)}${glyph} `;
  const prefixWidth = indent + displayWidth(ctx.theme.noticeGlyph) + 1;
  const width = Math.max(1, ctx.width - prefixWidth);
  return wrapText(item.text, width)
    .map((line, at) => (at === 0 ? prefix + line : `${" ".repeat(prefixWidth)}${line}`))
    .join("\n");
};

/** Render one transcript item to a block of lines (no trailing newline). */
export const renderItem = (item: ChatItem, options: RenderOptions = {}): string => {
  const ctx = context(options);
  switch (item.kind) {
    case "user":
      return renderUser(item, ctx);
    case "assistant":
      return renderAssistant(item, ctx);
    case "tool":
      return renderTool(item, ctx);
    case "system":
      return renderSystem(item, ctx);
  }
};

/**
 * Render a full transcript, separating items with a blank line.
 *
 * @param items - Items in display order.
 * @param options - Width, palette, theme and spinner frame.
 */
export const renderTranscript = (
  items: readonly ChatItem[],
  options: RenderOptions = {},
): string =>
  items
    .map((item) => renderItem(item, options))
    .filter((block) => block !== "")
    .join("\n\n");

/** Render welcome text as indented markdown, like an assistant message. */
export const renderWelcome = (text: string, options: RenderOptions = {}): string => {
  const ctx = context(options);
  const markdown = renderMarkdown(text, {
    width: Math.max(1, ctx.width - ctx.theme.indent),
    painter: ctx.painter,
    codeBar: ctx.theme.codeBar,
    quoteBar: ctx.theme.quoteBar,
    bullet: ctx.theme.bullet,
  });
  return indentBlock(markdown, ctx.theme.indent);
};

/** Options for {@link renderComposer}. */
export interface ComposerRenderOptions extends RenderOptions {
  /** Slash commands matching the current draft, shown as a menu. */
  readonly matches?: readonly SlashCommand[];
  /** Show the keybinding hint. Defaults to true. */
  readonly hint?: boolean;
}

/**
 * Render the composer: a glyph-prefixed, cursor-marked buffer plus optional
 * slash-command menu and key hint.
 *
 * The cursor is inserted as a glyph before wrapping, so long lines wrap while
 * the physical line count stays accurate for redraws.
 */
export const renderComposer = (
  value: string,
  cursor: number,
  options: ComposerRenderOptions = {},
): string => {
  const ctx = context(options);
  const glyphWidth = displayWidth(ctx.theme.promptGlyph) + 1;
  const width = Math.max(1, ctx.width - glyphWidth);
  const safeCursor = Math.max(0, Math.min(cursor, value.length));

  // Split into logical lines while tracking code-unit offsets.
  const logical: { text: string; start: number }[] = [];
  let start = 0;
  for (const line of value.split("\n")) {
    logical.push({ text: line, start });
    start += line.length + 1;
  }

  const rows: string[] = [];
  logical.forEach(({ text, start: lineStart }, lineIndex) => {
    const lineEnd = lineStart + text.length;
    const marked =
      safeCursor >= lineStart && safeCursor <= lineEnd
        ? text.slice(0, safeCursor - lineStart) +
          ctx.theme.cursorGlyph +
          text.slice(safeCursor - lineStart)
        : text;
    const wrapped = wrapText(marked, width);
    wrapped.forEach((row, at) => {
      if (lineIndex === 0 && at === 0) rows.push(`${ctx.painter.cyan(ctx.theme.promptGlyph)} ${row}`);
      else rows.push(`${" ".repeat(glyphWidth)}${row}`);
    });
  });
  if (rows.length === 0) rows.push(`${ctx.painter.cyan(ctx.theme.promptGlyph)} ${ctx.theme.cursorGlyph}`);

  const matches = options.matches ?? [];
  if (matches.length > 0) {
    rows.push("");
    for (const command of matches.slice(0, 6)) {
      const name = `/${command.name}`;
      const description = command.description;
      const namePart = ctx.painter.cyan(name);
      const used = glyphWidth + displayWidth(name) + 1;
      const room = ctx.width - used;
      const desc = room > 4 ? ` ${ctx.painter.dim(truncate(description, room - 1))}` : "";
      rows.push(`${" ".repeat(glyphWidth)}${namePart}${desc}`);
    }
  }

  if (options.hint !== false) {
    rows.push("");
    rows.push(
      `${" ".repeat(glyphWidth)}${ctx.painter.dim("Enter send · Ctrl+J newline · /help")}`,
    );
  }

  return rows.join("\n");
};
