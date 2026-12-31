/**
 * Raw keypress reading for interactive prompts.
 *
 * Only used when both streams are terminals; every caller falls back to plain
 * line input otherwise. The generator restores the terminal in `finally`, so a
 * `break`, a thrown error or a cancellation all leave raw mode.
 */

import { StringDecoder } from "node:string_decoder";
import type { Readable, Writable } from "node:stream";

/** A control key that editors and list prompts bind to an action. */
export type ControlKey = "a" | "e" | "u" | "w" | "k" | "d";

/** One keypress, with escape sequences already decoded. */
export type Key =
  | { readonly type: "up" }
  | { readonly type: "down" }
  | { readonly type: "left" }
  | { readonly type: "right" }
  | { readonly type: "home" }
  | { readonly type: "end" }
  | { readonly type: "pageup" }
  | { readonly type: "pagedown" }
  | { readonly type: "delete" }
  | { readonly type: "escape" }
  | { readonly type: "enter" }
  | { readonly type: "newline" }
  | { readonly type: "space" }
  | { readonly type: "tab" }
  | { readonly type: "backspace" }
  | { readonly type: "cancel" }
  | { readonly type: "control"; readonly key: ControlKey }
  | { readonly type: "char"; readonly value: string };

/** Streams a prompt reads from and writes to. */
export interface KeyOptions {
  readonly input?: Readable;
  readonly output?: Writable;
}

/** A readable that is a TTY and can switch to raw mode. */
interface RawInput extends Readable {
  readonly isTTY?: boolean;
  readonly isRaw?: boolean;
  setRawMode?(mode: boolean): void;
}

const inputOf = (options: KeyOptions): Readable => options.input ?? process.stdin;
const outputOf = (options: KeyOptions): Writable => options.output ?? process.stdout;

/**
 * How long a trailing ESC waits for the rest of a split escape sequence.
 *
 * A sequence almost always arrives in one chunk; this only covers a read that
 * ends right after the ESC. Long enough for a slow terminal, short enough that
 * a real Escape press still feels immediate.
 */
const ESCAPE_TIMEOUT = 50;

/** True when an interactive, raw-mode prompt is possible. */
export const isInteractive = (options: KeyOptions = {}): boolean => {
  const input = inputOf(options) as Partial<RawInput>;
  const output = outputOf(options) as Partial<Writable> & { isTTY?: boolean };
  return Boolean(input.isTTY === true && output.isTTY === true && typeof input.setRawMode === "function");
};

/** A CSI sequence: `ESC [ parameters final`. */
// eslint-disable-next-line no-control-regex -- matching the ESC byte is the point
const CSI = /^\u001b\[[0-9;:<=>?]*[A-Za-z~]/;
/** An SS3 sequence (application cursor mode): `ESC O final`. */
// eslint-disable-next-line no-control-regex -- matching the ESC byte is the point
const SS3 = /^\u001bO[A-Za-z]/;

/** Control characters that carry an editing meaning. */
const CONTROLS: Readonly<Record<string, ControlKey>> = {
  "\u0001": "a",
  "\u0004": "d",
  "\u0005": "e",
  "\u000b": "k",
  "\u0015": "u",
  "\u0017": "w",
};

/** Map a CSI/SS3 final byte (plus parameters) to a key. */
const sequenceKey = (code: string, params: string): Key | undefined => {
  if (code === "A") return { type: "up" };
  if (code === "B") return { type: "down" };
  if (code === "C") return { type: "right" };
  if (code === "D") return { type: "left" };
  if (code === "H") return { type: "home" };
  if (code === "F") return { type: "end" };
  if (code === "Z") return { type: "tab" };
  if (code !== "~") return undefined;
  const first = params.split(";")[0];
  if (first === "1" || first === "7") return { type: "home" };
  if (first === "4" || first === "8") return { type: "end" };
  if (first === "3") return { type: "delete" };
  if (first === "5") return { type: "pageup" };
  if (first === "6") return { type: "pagedown" };
  return undefined;
};

/**
 * Split complete keys off a buffer, keeping an incomplete escape sequence for
 * the next chunk.
 */
const parseKeys = (buffer: string): { keys: Key[]; rest: string } => {
  const keys: Key[] = [];
  let index = 0;

  while (index < buffer.length) {
    const rest = buffer.slice(index);

    if (rest.startsWith("\u001b[")) {
      // A CSI sequence is `ESC [ parameters final`; consume it whole so the
      // parameter bytes of e.g. Ctrl-Up (`ESC [ 1 ; 5 A`) are not read as text.
      const csi = CSI.exec(rest);
      if (csi === null) break;
      index += csi[0].length;
      const code = csi[0].charAt(csi[0].length - 1);
      const key = sequenceKey(code, csi[0].slice(2, -1));
      if (key !== undefined) keys.push(key);
      continue;
    }

    if (rest.startsWith("\u001bO")) {
      const ss3 = SS3.exec(rest);
      if (ss3 === null) break;
      index += ss3[0].length;
      const key = sequenceKey(ss3[0].charAt(ss3[0].length - 1), "");
      if (key !== undefined) keys.push(key);
      continue;
    }

    const codePoint = rest.codePointAt(0);
    if (codePoint === undefined) break;
    const character = String.fromCodePoint(codePoint);
    // A trailing ESC may be the start of a CSI/SS3 sequence split across
    // chunks, so keep it pending until more input or the timeout decides.
    if (character === "\u001b" && rest.length === 1) break;
    index += character.length;
    // As an Alt prefix the ESC is dropped and the next character is read
    // normally.
    if (character === "\u001b") continue;

    const control = CONTROLS[character];
    if (character === "\u0003") keys.push({ type: "cancel" });
    else if (control !== undefined) keys.push({ type: "control", key: control });
    else if (character === "\r") keys.push({ type: "enter" });
    else if (character === "\n") keys.push({ type: "newline" });
    else if (character === " ") keys.push({ type: "space" });
    else if (character === "\t") keys.push({ type: "tab" });
    else if (character === "\u007f" || character === "\b") keys.push({ type: "backspace" });
    else if (character >= " ") keys.push({ type: "char", value: character });
  }

  return { keys, rest: buffer.slice(index) };
};

/**
 * Yield keypresses until the consumer stops or the input ends.
 *
 * @param options - Streams to read from and (for TTY detection) write to.
 */
export async function* keypresses(options: KeyOptions = {}): AsyncGenerator<Key> {
  const input = inputOf(options) as RawInput;
  const wasRaw = input.isRaw ?? false;
  input.setRawMode?.(true);
  input.resume();

  const queue: Key[] = [];
  let pending = "";
  let done = false;
  let notify: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  // A UTF-8 character can be split across chunks; decoding each chunk on its
  // own would turn the halves into replacement characters.
  const decoder = new StringDecoder("utf8");

  const wake = (): void => {
    notify?.();
    notify = undefined;
  };

  const stopTimer = (): void => {
    if (timer === undefined) return;
    clearTimeout(timer);
    timer = undefined;
  };

  /**
   * The sequence never completed: read the ESC as a press of its own and drop
   * the rest. Emitting the parameter bytes as text would feed them to prompts
   * that ignore Escape, such as password input.
   */
  const flushPending = (): void => {
    timer = undefined;
    if (pending === "") return;
    pending = "";
    queue.push({ type: "escape" });
    wake();
  };

  const scheduleFlush = (): void => {
    if (timer !== undefined || pending === "") return;
    timer = setTimeout(flushPending, ESCAPE_TIMEOUT);
  };

  const onData = (chunk: Buffer | string): void => {
    stopTimer();
    const text = typeof chunk === "string" ? chunk : decoder.write(chunk);
    const parsed = parseKeys(pending + text);
    pending = parsed.rest;
    queue.push(...parsed.keys);
    scheduleFlush();
    wake();
  };

  const onEnd = (): void => {
    if (pending !== "") flushPending();
    done = true;
    wake();
  };

  input.on("data", onData);
  input.on("end", onEnd);

  try {
    for (;;) {
      const key = queue.shift();
      if (key !== undefined) {
        yield key;
        continue;
      }
      if (done) return;
      await new Promise<void>((resolve) => {
        notify = resolve;
      });
    }
  } finally {
    stopTimer();
    input.off("data", onData);
    input.off("end", onEnd);
    input.setRawMode?.(wasRaw);
    input.pause();
  }
}
