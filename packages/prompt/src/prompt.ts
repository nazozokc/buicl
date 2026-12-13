import { createInterface, type Interface } from "node:readline/promises";
import type { Readable, Writable } from "node:stream";
import { StringDecoder } from "node:string_decoder";

/** Prompt input/output streams. Defaults to process stdin/stdout; TTY is not required. */
export interface PromptOptions {
  readonly input?: Readable;
  readonly output?: Writable;
}

/** Raised when input ends or the user interrupts a prompt. */
export class PromptCancelledError extends Error {
  constructor(message = "prompt cancelled") {
    super(message);
    this.name = "PromptCancelledError";
  }
}

export interface TextPromptOptions extends PromptOptions {
  readonly default?: string;
  /** Return an error message to reject the value and ask again. */
  readonly validate?: (value: string) => string | undefined | Promise<string | undefined>;
}

/** A pending question waiting for the next line. */
interface Waiter {
  readonly resolve: (line: string) => void;
  readonly reject: (error: Error) => void;
}

/**
 * Per-input-stream state shared by every prompt call.
 *
 * A fresh `readline` interface per call reads ahead and then discards the lines
 * it buffered, so `text("A")` followed by `text("B")` over a pipe loses the
 * second answer. Keeping the queue on the stream instead lets each call pick up
 * where the previous one stopped.
 */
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

const readerFor = (input: Readable): Reader => {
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

const withInterface = async <T>(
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
    reader.rl?.close();
    reader.rl = undefined;
  }
};

/** Ask for text, optionally displaying a default and retrying rejected values. */
export const text = (message: string, options: TextPromptOptions = {}): Promise<string> =>
  withInterface(options, async (question, output) => {
    const suffix = options.default === undefined ? ": " : ` (${options.default}): `;
    for (;;) {
      const answer = await question(`${message}${suffix}`);
      const value = answer === "" && options.default !== undefined ? options.default : answer;
      const problem = await options.validate?.(value);
      if (problem === undefined) return value;
      output.write(`${problem}\n`);
    }
  });

/** Ask a yes/no question. Empty input uses the default, which is false by default. */
export const confirm = (
  message: string,
  options: PromptOptions & { readonly default?: boolean } = {},
): Promise<boolean> =>
  withInterface(options, async (question, output) => {
    const defaultValue = options.default ?? false;
    const hint = defaultValue ? "Y/n" : "y/N";
    for (;;) {
      const answer = (await question(`${message} [${hint}] `)).trim().toLowerCase();
      if (answer === "") return defaultValue;
      if (answer === "y" || answer === "yes") return true;
      if (answer === "n" || answer === "no") return false;
      output.write("Please answer yes or no.\n");
    }
  });

/** Present numbered choices and return the selected choice, retrying invalid input. */
export const select = <const T extends string>(
  message: string,
  choices: readonly T[],
  options: PromptOptions = {},
): Promise<T> => {
  if (choices.length === 0)
    return Promise.reject(new RangeError("select requires at least one choice"));
  return withInterface(options, async (question, output) => {
    for (;;) {
      output.write(
        `${message}\n${choices.map((choice, index) => `  ${index + 1}) ${choice}`).join("\n")}\n`,
      );
      const answer = (await question("Choice: ")).trim();
      const index = Number(answer) - 1;
      if (/^\d+$/.test(answer) && index >= 0 && index < choices.length) return choices[index] as T;
      output.write(`Choose a number from 1 to ${choices.length}.\n`);
    }
  });
};

export interface NumberPromptOptions extends PromptOptions {
  readonly default?: number;
  readonly min?: number;
  readonly max?: number;
  /** Require a whole number. Defaults to true. */
  readonly integer?: boolean;
  /** Return an error message to reject the value and ask again. */
  readonly validate?: (value: number) => string | undefined | Promise<string | undefined>;
}

/** Ask for a number, retrying non-numeric, out-of-range and rejected values. */
export const number = (message: string, options: NumberPromptOptions = {}): Promise<number> =>
  withInterface(options, async (question, output) => {
    const integer = options.integer ?? true;
    const suffix = options.default === undefined ? ": " : ` (${options.default}): `;
    for (;;) {
      const answer = (await question(`${message}${suffix}`)).trim();
      if (answer === "" && options.default !== undefined) return options.default;
      const value = Number(answer);
      if (answer === "" || Number.isNaN(value)) {
        output.write("Please enter a number.\n");
        continue;
      }
      if (integer && !Number.isInteger(value)) {
        output.write("Please enter an integer.\n");
        continue;
      }
      if (options.min !== undefined && value < options.min) {
        output.write(`Enter a number greater than or equal to ${options.min}.\n`);
        continue;
      }
      if (options.max !== undefined && value > options.max) {
        output.write(`Enter a number less than or equal to ${options.max}.\n`);
        continue;
      }
      const problem = await options.validate?.(value);
      if (problem === undefined) return value;
      output.write(`${problem}\n`);
    }
  });

export interface PasswordPromptOptions extends PromptOptions {
  /** Character echoed while typing on a TTY. Defaults to "*". */
  readonly mask?: string;
  /** Return an error message to reject the value and ask again. */
  readonly validate?: (value: string) => string | undefined | Promise<string | undefined>;
}

type RawStream = Readable & {
  readonly isTTY?: boolean;
  readonly isRaw?: boolean;
  readonly setRawMode?: (mode: boolean) => void;
};

/** Read one line on a TTY with raw mode, echoing a mask instead of the input. */
const readSecret = (
  input: RawStream,
  output: Writable,
  message: string,
  mask: string,
): Promise<string> => {
  output.write(message);
  return new Promise<string>((resolve, reject) => {
    const wasRaw = input.isRaw ?? false;
    input.setRawMode?.(true);
    input.resume();
    const decoder = new StringDecoder("utf8");
    let value = "";
    let done = false;
    const finish = (error?: Error): void => {
      if (done) return;
      done = true;
      input.off("data", onData);
      input.off("end", onEnd);
      input.setRawMode?.(wasRaw);
      input.pause();
      if (error === undefined) resolve(value);
      else reject(error);
    };
    const onEnd = (): void => finish(new PromptCancelledError());
    const onData = (chunk: Buffer): void => {
      for (const char of decoder.write(chunk)) {
        if (char === "\r" || char === "\n") {
          output.write("\n");
          finish();
          return;
        }
        if (char === "\x03" || char === "\x04") {
          output.write("\n");
          finish(new PromptCancelledError());
          return;
        }
        if (char === "\x7f" || char === "\b") {
          if (value !== "") {
            value = value.slice(0, -1);
            output.write("\b \b");
          }
          continue;
        }
        value += char;
        output.write(mask);
      }
    };
    input.on("data", onData);
    input.on("end", onEnd);
  });
};

/**
 * Ask for a secret. On a TTY the input is hidden behind `mask`; when the input
 * is not a terminal (pipe, tests) it falls back to a plain line read.
 */
export const password = async (
  message: string,
  options: PasswordPromptOptions = {},
): Promise<string> => {
  const output = options.output ?? process.stdout;
  const input = options.input ?? process.stdin;
  const reader = readerFor(input);
  const raw = input as RawStream;
  const masked = Boolean(raw.isTTY) && typeof raw.setRawMode === "function";

  const ask = (): Promise<string> => {
    const buffered = reader.lines.shift();
    if (buffered !== undefined) return Promise.resolve(buffered);
    if (reader.ended) return Promise.reject(new PromptCancelledError());
    if (masked) return readSecret(raw, output, message, options.mask ?? "*");
    return withInterface(options, (question) => question(message));
  };

  for (;;) {
    const value = await ask();
    const problem = await options.validate?.(value);
    if (problem === undefined) return value;
    output.write(`${problem}\n`);
  }
};
