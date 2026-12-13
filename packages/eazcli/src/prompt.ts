import { createInterface } from "node:readline/promises";
import type { Readable, Writable } from "node:stream";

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

const withInterface = async <T>(
  options: PromptOptions,
  run: (question: (message: string) => Promise<string>, output: Writable) => Promise<T>,
): Promise<T> => {
  const output = options.output ?? process.stdout;
  const rl = createInterface({
    input: options.input ?? process.stdin,
    output,
    terminal: Boolean((output as NodeJS.WriteStream).isTTY),
  });
  const lines: string[] = [];
  let waiting: ((line: string) => void) | undefined;
  let closed = false;
  let cancel: (() => void) | undefined;
  const onLine = (line: string): void => {
    if (waiting !== undefined) {
      const resolve = waiting;
      waiting = undefined;
      resolve(line);
    } else {
      lines.push(line);
    }
  };
  const onClose = (): void => {
    closed = true;
    cancel?.();
  };
  const onSigint = (): void => {
    cancel?.();
    rl.close();
  };
  rl.on("line", onLine);
  rl.on("close", onClose);
  rl.on("SIGINT", onSigint);
  const question = (message: string): Promise<string> => {
    output.write(message);
    const line = lines.shift();
    if (line !== undefined) return Promise.resolve(line);
    if (closed) return Promise.reject(new PromptCancelledError());
    return new Promise<string>((resolve, reject) => {
      waiting = resolve;
      cancel = () => {
        waiting = undefined;
        reject(new PromptCancelledError());
      };
    });
  };

  try {
    return await run(question, output);
  } finally {
    rl.removeListener("line", onLine);
    rl.removeListener("close", onClose);
    rl.removeListener("SIGINT", onSigint);
    rl.close();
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
