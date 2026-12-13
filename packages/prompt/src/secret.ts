/** Secret input: raw-mode masked reading on a TTY, plain line read otherwise. */

import type { Readable, Writable } from "node:stream";
import { StringDecoder } from "node:string_decoder";
import { PromptCancelledError } from "./errors.ts";
import { type PromptOptions, readerFor, withInterface } from "./reader.ts";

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
            // One mask was written per code point, so erase one code point,
            // not one UTF-16 unit (which would split an emoji surrogate pair).
            value = value.replace(/.$/u, "");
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
