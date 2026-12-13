/**
 * Line reader shared by every prompt.
 *
 * A fresh `readline` interface per call reads ahead and then discards the lines
 * it buffered, so `text("A")` followed by `text("B")` over a pipe loses the
 * second answer. Keeping the queue on the stream instead lets each call pick up
 * where the previous one stopped.
 */

import { createInterface, type Interface } from "node:readline/promises";
import type { Readable, Writable } from "node:stream";
import { PromptCancelledError } from "./errors.ts";

/** Prompt input/output streams. Defaults to process stdin/stdout; TTY is not required. */
export interface PromptOptions {
  readonly input?: Readable;
  readonly output?: Writable;
}

/** A pending question waiting for the next line. */
interface Waiter {
  readonly resolve: (line: string) => void;
  readonly reject: (error: Error) => void;
}

/** Per-input-stream state shared by every prompt call. */
interface Reader {
  readonly input: Readable;
  lines: string[];
  waiters: Waiter[];
  ended: boolean;
  rl: Interface | undefined;
}

const readers = new WeakMap<Readable, Reader>();

const rejectWaiters = (reader: Reader): void => {
  const pending = reader.waiters.splice(0);
  for (const waiter of pending) waiter.reject(new PromptCancelledError());
};

/** The reader for an input stream, created on first use. */
export const readerFor = (input: Readable): Reader => {
  const existing = readers.get(input);
  if (existing !== undefined) return existing;
  const reader: Reader = {
    input,
    lines: [],
    waiters: [],
    ended: input.readableEnded,
    rl: undefined,
  };
  readers.set(input, reader);
  return reader;
};

const openInterface = (reader: Reader, output: Writable): Interface => {
  if (reader.rl !== undefined) return reader.rl;
  const rl = createInterface({
    input: reader.input,
    output,
    terminal: Boolean((output as NodeJS.WriteStream).isTTY),
  });
  rl.on("line", (line) => {
    const waiter = reader.waiters.shift();
    if (waiter === undefined) reader.lines.push(line);
    else waiter.resolve(line);
  });
  rl.on("close", () => {
    if (reader.rl === rl) reader.rl = undefined;
    // Closing on our own leaves the stream open; closing because the input
    // ended must fail the questions still waiting for a line.
    if (reader.input.readableEnded) {
      reader.ended = true;
      rejectWaiters(reader);
    }
  });
  rl.on("SIGINT", () => {
    rejectWaiters(reader);
    rl.close();
  });
  reader.rl = rl;
  return rl;
};

/**
 * Run `body` with a question function bound to the stream's reader.
 *
 * The interface is closed when the body finishes, but buffered lines stay on
 * the reader for the next prompt.
 */
export const withInterface = async <T>(
  options: PromptOptions,
  run: (question: (message: string) => Promise<string>, output: Writable) => Promise<T>,
): Promise<T> => {
  const output = options.output ?? process.stdout;
  const input = options.input ?? process.stdin;
  const reader = readerFor(input);

  const question = (message: string): Promise<string> => {
    output.write(message);
    const line = reader.lines.shift();
    if (line !== undefined) return Promise.resolve(line);
    if (reader.ended) return Promise.reject(new PromptCancelledError());
    openInterface(reader, output);
    return new Promise<string>((resolve, reject) => {
      reader.waiters.push({ resolve, reject });
    });
  };

  try {
    return await run(question, output);
  } finally {
    // Another prompt may still be waiting on the shared interface; only the
    // last one out closes it.
    if (reader.waiters.length === 0) {
      reader.rl?.close();
      reader.rl = undefined;
    }
  }
};
