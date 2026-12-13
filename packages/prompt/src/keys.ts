/**
 * Raw keypress reading for interactive prompts.
 *
 * Only used when both streams are terminals; every caller falls back to plain
 * line input otherwise. The generator restores the terminal in `finally`, so a
 * `break`, a thrown error or a cancellation all leave raw mode.
 */

import type { Readable, Writable } from "node:stream";

/** One keypress, with escape sequences already decoded. */
export type Key =
  | { readonly type: "up" }
  | { readonly type: "down" }
  | { readonly type: "left" }
  | { readonly type: "right" }
  | { readonly type: "enter" }
  | { readonly type: "space" }
  | { readonly type: "tab" }
  | { readonly type: "backspace" }
  | { readonly type: "cancel" }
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

/** True when an interactive, raw-mode prompt is possible. */
export const isInteractive = (options: KeyOptions = {}): boolean => {
  const input = inputOf(options) as Partial<RawInput>;
  const output = outputOf(options) as Partial<Writable> & { isTTY?: boolean };
  return Boolean(input.isTTY === true && output.isTTY === true && typeof input.setRawMode === "function");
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
      // eslint-disable-next-line no-control-regex -- matching the ESC byte is the point
      const csi = /^\u001b\[[0-9;:<=>?]*[A-Za-z~]/.exec(rest);
      if (csi === null) break;
      index += csi[0].length;
      const code = csi[0].charAt(csi[0].length - 1);
      if (code === "A") keys.push({ type: "up" });
      else if (code === "B") keys.push({ type: "down" });
      else if (code === "C") keys.push({ type: "right" });
      else if (code === "D") keys.push({ type: "left" });
      continue;
    }

    const character = rest.charAt(0);
    index++;
    if (character === "\u0003") keys.push({ type: "cancel" });
    else if (character === "\r" || character === "\n") keys.push({ type: "enter" });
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

  const wake = (): void => {
    notify?.();
    notify = undefined;
  };

  const onData = (chunk: Buffer | string): void => {
    const parsed = parseKeys(pending + chunk.toString());
    pending = parsed.rest;
    queue.push(...parsed.keys);
    wake();
  };

  const onEnd = (): void => {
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
    input.off("data", onData);
    input.off("end", onEnd);
    input.setRawMode?.(wasRaw);
    input.pause();
  }
}
