/** Line-based prompts: text, yes/no, multi-line, date and number. */

import { PromptCancelledError } from "./errors.ts";
import { isInteractive, keypresses } from "./keys.ts";
import { isCancel } from "./navigate.ts";
import { type PromptOptions, withInterface } from "./reader.ts";
import { finishList, renderRows } from "./screen.ts";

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
export const confirm = async (
  message: string,
  options: PromptOptions & { readonly default?: boolean } = {},
): Promise<boolean> => {
  const defaultValue = options.default ?? false;
  const hint = defaultValue ? "Y/n" : "y/N";

  if (!isInteractive(options)) {
    return withInterface(options, async (question, output) => {
      for (;;) {
        const answer = (await question(`${message} [${hint}] `)).trim().toLowerCase();
        if (answer === "") return defaultValue;
        if (answer === "y" || answer === "yes") return true;
        if (answer === "n" || answer === "no") return false;
        output.write("Please answer yes or no.\n");
      }
    });
  }

  const output = options.output ?? process.stdout;
  const drawn = renderRows(output, [`${message} [${hint}]`]);
  for await (const key of keypresses(options)) {
    if (isCancel(key)) {
      finishList(output, drawn, `${message} (cancelled)`);
      throw new PromptCancelledError();
    }
    let answer: boolean | undefined;
    if (key.type === "enter") answer = defaultValue;
    else if (key.type === "char") {
      const value = key.value.toLowerCase();
      if (value === "y") answer = true;
      else if (value === "n") answer = false;
    }
    if (answer === undefined) continue;
    finishList(output, drawn, `${message} ${answer ? "yes" : "no"}`);
    return answer;
  }
  finishList(output, drawn, `${message} (cancelled)`);
  throw new PromptCancelledError();
};

export interface MultilineOptions extends PromptOptions {
  /** Line that finishes the input. Defaults to `.`. */
  readonly end?: string;
  readonly default?: string;
}

/**
 * Read several lines until the terminator line or end of input.
 *
 * End of input after at least one line finishes the value instead of
 * cancelling, so `printf 'a\nb\n' | prompt` works.
 */
export const multiline = (message: string, options: MultilineOptions = {}): Promise<string> =>
  withInterface(options, async (question, output) => {
    const end = options.end ?? ".";
    const lines: string[] = [];
    output.write(`${message} (finish with '${end}')\n`);
    for (;;) {
      let line: string;
      try {
        line = await question("");
      } catch (error) {
        if (error instanceof PromptCancelledError && lines.length > 0) break;
        throw error;
      }
      if (line === end) break;
      lines.push(line);
    }
    const value = lines.join("\n");
    return value === "" && options.default !== undefined ? options.default : value;
  });

export interface DatePromptOptions extends PromptOptions {
  readonly default?: Date;
  readonly min?: Date;
  readonly max?: Date;
  readonly validate?: (value: Date) => string | undefined | Promise<string | undefined>;
}

/** `YYYY-MM-DD` in local time. */
const formatDate = (date: Date): string =>
  `${String(date.getFullYear()).padStart(4, "0")}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

/** Parse `YYYY-MM-DD`, rejecting dates that roll over (2024-02-31). */
const parseDate = (text: string): Date | undefined => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (match === null) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  // `new Date(year, ...)` maps 0-99 to 1900-1999, so set the year explicitly.
  const date = new Date(0);
  date.setFullYear(year, month - 1, day);
  date.setHours(0, 0, 0, 0);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return undefined;
  }
  return date;
};

/** Ask for a date as `YYYY-MM-DD`, retrying invalid and out-of-range values. */
export const date = (message: string, options: DatePromptOptions = {}): Promise<Date> =>
  withInterface(options, async (question, output) => {
    const suffix = options.default === undefined ? ": " : ` (${formatDate(options.default)}): `;
    for (;;) {
      const answer = (await question(`${message}${suffix}`)).trim();
      const raw = answer === "" && options.default !== undefined ? formatDate(options.default) : answer;
      const value = parseDate(raw);
      if (value === undefined) {
        output.write("Enter a date as YYYY-MM-DD.\n");
        continue;
      }
      if (options.min !== undefined && value < options.min) {
        output.write(`Enter a date on or after ${formatDate(options.min)}.\n`);
        continue;
      }
      if (options.max !== undefined && value > options.max) {
        output.write(`Enter a date on or before ${formatDate(options.max)}.\n`);
        continue;
      }
      const problem = await options.validate?.(value);
      if (problem === undefined) return value;
      output.write(`${problem}\n`);
    }
  });

export interface NumberPromptOptions extends PromptOptions {
  readonly default?: number;
  readonly min?: number;
  readonly max?: number;
  /** Require a whole number. Defaults to true. */
  readonly integer?: boolean;
  /** Return an error message to reject the value and ask again. */
  readonly validate?: (value: number) => string | undefined | Promise<string | undefined>;
}

/** Plain decimal notation: no hex/binary literals and no `Infinity`. */
const DECIMAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

/** Ask for a number, retrying non-numeric, out-of-range and rejected values. */
export const number = (message: string, options: NumberPromptOptions = {}): Promise<number> =>
  withInterface(options, async (question, output) => {
    const integer = options.integer ?? true;
    const suffix = options.default === undefined ? ": " : ` (${options.default}): `;
    for (;;) {
      const answer = (await question(`${message}${suffix}`)).trim();
      const useDefault = answer === "" && options.default !== undefined;
      if (!useDefault && !DECIMAL.test(answer)) {
        output.write("Please enter a number.\n");
        continue;
      }
      const value = useDefault ? (options.default as number) : Number(answer);
      if (!Number.isFinite(value)) {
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
