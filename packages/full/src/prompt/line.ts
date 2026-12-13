/** Line-based prompts: text, yes/no, numbered choice and number. */

import { type PromptOptions, withInterface } from "./reader.ts";

export interface TextPromptOptions extends PromptOptions {
  readonly default?: string;
  /** Return an error message to reject the value and ask again. */
  readonly validate?: (value: string) => string | undefined | Promise<string | undefined>;
}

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
