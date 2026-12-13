/** Line-based prompts: text, yes/no, choice, checkbox, number and friends. */

import { PromptCancelledError } from "./errors.ts";
import { isInteractive, keypresses } from "./keys.ts";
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

/** Clear a block of `lines` drawn above the cursor. */
const clearLines = (output: PromptOptions["output"], lines: number): void => {
  if (lines <= 0) return;
  (output ?? process.stdout).write(`\u001b[${lines}A\r\u001b[J`);
};

/** Numbered fallback used when the streams are not interactive. */
const selectNumbered = <T extends string>(
  message: string,
  choices: readonly T[],
  options: PromptOptions,
): Promise<T> =>
  withInterface(options, async (question, output) => {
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

/**
 * Present choices and return the selected one.
 *
 * On a terminal the list is navigable with the arrow keys and Enter; over a
 * pipe it falls back to numbered input.
 */
export const select = async <const T extends string>(
  message: string,
  choices: readonly T[],
  options: PromptOptions = {},
): Promise<T> => {
  if (choices.length === 0) {
    throw new RangeError("select requires at least one choice");
  }
  if (!isInteractive(options)) return selectNumbered(message, choices, options);

  const output = options.output ?? process.stdout;
  let index = 0;
  let drawn = 0;

  const render = (): void => {
    clearLines(output, drawn);
    const rows = [message, ...choices.map((choice, at) => `${at === index ? "❯" : " "} ${choice}`)];
    output.write(`${rows.join("\n")}\n`);
    drawn = rows.length;
  };

  render();
  for await (const key of keypresses(options)) {
    if (key.type === "up") index = (index - 1 + choices.length) % choices.length;
    else if (key.type === "down") index = (index + 1) % choices.length;
    else if (key.type === "cancel") throw new PromptCancelledError();
    else if (key.type === "enter") {
      clearLines(output, drawn);
      output.write(`${message} ${choices[index]}\n`);
      return choices[index] as T;
    } else continue;
    render();
  }
  throw new PromptCancelledError();
};

export interface CheckboxOptions<T extends string = string> extends PromptOptions {
  /** 1-based indices checked when the answer is empty. */
  readonly defaults?: readonly number[];
  /** Minimum number of selections. */
  readonly min?: number;
  /** Maximum number of selections. */
  readonly max?: number;
  /** Return an error message to reject the selection and ask again. */
  readonly validate?: (values: readonly T[]) => string | undefined | Promise<string | undefined>;
}

/** Parse `1 3` / `1,3` into sorted, de-duplicated 0-based indices. */
const parseSelection = (answer: string, count: number): number[] | undefined => {
  const tokens = answer.split(/[\s,]+/).filter((token) => token !== "");
  const picked: number[] = [];

  for (const token of tokens) {
    if (!/^\d+$/.test(token)) return undefined;
    const index = Number(token) - 1;
    if (index < 0 || index >= count) return undefined;
    if (!picked.includes(index)) picked.push(index);
  }

  return picked.sort((a, b) => a - b);
};

/** Numbered fallback for `checkbox`. */
const checkboxNumbered = <T extends string>(
  message: string,
  choices: readonly T[],
  defaults: readonly number[],
  options: CheckboxOptions<T>,
): Promise<T[]> =>
  withInterface(options, async (question, output) => {
    for (;;) {
      const rows = choices.map(
        (choice, index) =>
          `  ${defaults.includes(index + 1) ? "[x]" : "[ ]"} ${index + 1}) ${choice}`,
      );
      output.write(`${message}\n${rows.join("\n")}\n`);

      const answer = (await question("Selection: ")).trim();
      const indices =
        answer === ""
          ? [...new Set(defaults)].map((index) => index - 1).sort((a, b) => a - b)
          : parseSelection(answer, choices.length);

      if (indices === undefined) {
        output.write(
          `Choose numbers from 1 to ${choices.length}, separated by spaces or commas.\n`,
        );
        continue;
      }
      if (options.min !== undefined && indices.length < options.min) {
        output.write(`Choose at least ${options.min}.\n`);
        continue;
      }
      if (options.max !== undefined && indices.length > options.max) {
        output.write(`Choose at most ${options.max}.\n`);
        continue;
      }

      const values: T[] = [];
      for (const index of indices) {
        const choice = choices[index];
        if (choice !== undefined) values.push(choice);
      }

      const problem = await options.validate?.(values);
      if (problem === undefined) return values;
      output.write(`${problem}\n`);
    }
  });

/**
 * Present choices as checkboxes and return every selected choice.
 *
 * On a terminal: arrows move, Space toggles, `a` toggles all, Enter confirms.
 * Over a pipe: numbers separated by spaces or commas (`1 3`); an empty answer
 * uses `defaults`. The result follows the choice order.
 */
export const checkbox = async <const T extends string>(
  message: string,
  choices: readonly T[],
  options: CheckboxOptions<T> = {},
): Promise<T[]> => {
  if (choices.length === 0) {
    throw new RangeError("checkbox requires at least one choice");
  }

  const defaults = options.defaults ?? [];
  for (const index of defaults) {
    if (!Number.isInteger(index) || index < 1 || index > choices.length) {
      throw new RangeError(`checkbox default ${index} is outside 1..${choices.length}`);
    }
  }

  if (!isInteractive(options)) {
    return checkboxNumbered(message, choices, defaults, options);
  }

  const output = options.output ?? process.stdout;
  const selected = new Set(defaults.map((index) => index - 1));
  let index = 0;
  let drawn = 0;
  let problem: string | undefined;

  const collect = (): T[] => {
    const values: T[] = [];
    for (let at = 0; at < choices.length; at++) {
      const choice = choices[at];
      if (choice !== undefined && selected.has(at)) values.push(choice);
    }
    return values;
  };

  const render = (): void => {
    clearLines(output, drawn);
    const rows = [
      message,
      ...choices.map(
        (choice, at) =>
          `${at === index ? "❯" : " "} ${selected.has(at) ? "[x]" : "[ ]"} ${choice}`,
      ),
      ...(problem === undefined ? [] : [problem]),
    ];
    output.write(`${rows.join("\n")}\n`);
    drawn = rows.length;
  };

  render();
  for await (const key of keypresses(options)) {
    if (key.type === "up") index = (index - 1 + choices.length) % choices.length;
    else if (key.type === "down") index = (index + 1) % choices.length;
    else if (key.type === "space") {
      if (selected.has(index)) selected.delete(index);
      else selected.add(index);
      problem = undefined;
    } else if (key.type === "char" && key.value === "a") {
      if (selected.size === choices.length) selected.clear();
      else for (let at = 0; at < choices.length; at++) selected.add(at);
      problem = undefined;
    } else if (key.type === "cancel") {
      throw new PromptCancelledError();
    } else if (key.type === "enter") {
      const values = collect();
      if (options.min !== undefined && values.length < options.min) {
        problem = `Choose at least ${options.min}.`;
      } else if (options.max !== undefined && values.length > options.max) {
        problem = `Choose at most ${options.max}.`;
      } else {
        const rejected = await options.validate?.(values);
        if (rejected === undefined) {
          clearLines(output, drawn);
          output.write(`${message} ${values.join(", ")}\n`);
          return values;
        }
        problem = rejected;
      }
    } else continue;
    render();
  }

  throw new PromptCancelledError();
};

export interface AutocompleteOptions extends PromptOptions {
  /** Accept free text when nothing matches. Defaults to false. */
  readonly allowCustom?: boolean;
  /** Compare case-sensitively. Defaults to false. */
  readonly caseSensitive?: boolean;
  /** Maximum suggestions drawn at once. Defaults to 8. */
  readonly limit?: number;
}

/**
 * Ask for text with suggestions from `choices`.
 *
 * On a terminal, typing filters the list; arrows move, Tab completes and Enter
 * accepts. Over a pipe, the line is matched by prefix.
 */
export const autocomplete = async <const T extends string>(
  message: string,
  choices: readonly T[],
  options: AutocompleteOptions = {},
): Promise<T | string> => {
  const allowCustom = options.allowCustom ?? false;
  const caseSensitive = options.caseSensitive ?? false;
  const normalize = (value: string): string => (caseSensitive ? value : value.toLowerCase());

  if (!isInteractive(options)) {
    const value = await text(`${message} (${choices.join(", ")})`, {
      ...options,
      validate: (answer) =>
        allowCustom ||
        choices.some((choice) => normalize(choice).startsWith(normalize(answer)))
          ? undefined
          : `Choose one of: ${choices.join(", ")}`,
    });
    // An exact answer wins over a longer choice that merely starts with it.
    return (
      choices.find((choice) => normalize(choice) === normalize(value)) ??
      choices.find((choice) => normalize(choice).startsWith(normalize(value))) ??
      value
    );
  }

  const output = options.output ?? process.stdout;
  const limit = options.limit ?? 8;
  let query = "";
  let index = 0;
  let drawn = 0;

  const filtered = (): readonly T[] =>
    choices.filter((choice) => normalize(choice).startsWith(normalize(query)));

  const render = (): void => {
    clearLines(output, drawn);
    const matches = filtered();
    const shown = matches.slice(0, limit);
    const rows = [
      `${message} ${query}`,
      ...shown.map((choice, at) => `${at === index ? "❯" : " "} ${choice}`),
      ...(matches.length > limit ? [`  … ${matches.length - limit} more`] : []),
    ];
    output.write(`${rows.join("\n")}\n`);
    drawn = rows.length;
  };

  render();
  for await (const key of keypresses(options)) {
    const matches = filtered();
    if (key.type === "char") {
      query += key.value;
      index = 0;
    } else if (key.type === "space") {
      query += " ";
      index = 0;
    } else if (key.type === "tab") {
      const match = matches[index] ?? matches[0];
      if (match !== undefined) {
        query = match;
        index = 0;
      }
    } else if (key.type === "backspace") {
      query = query.replace(/.$/u, "");
      index = 0;
    } else if (key.type === "up") {
      index = matches.length === 0 ? 0 : (index - 1 + matches.length) % matches.length;
    } else if (key.type === "down") {
      index = matches.length === 0 ? 0 : (index + 1) % matches.length;
    } else if (key.type === "cancel") {
      throw new PromptCancelledError();
    } else if (key.type === "enter") {
      const match = matches[index];
      if (match !== undefined || allowCustom) {
        const answer = match ?? query;
        clearLines(output, drawn);
        output.write(`${message} ${answer}\n`);
        return answer;
      }
    } else {
      continue;
    }
    render();
  }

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

/** Ask for a number, retrying non-numeric, out-of-range and rejected values. */
export const number = (message: string, options: NumberPromptOptions = {}): Promise<number> =>
  withInterface(options, async (question, output) => {
    const integer = options.integer ?? true;
    const suffix = options.default === undefined ? ": " : ` (${options.default}): `;
    for (;;) {
      const answer = (await question(`${message}${suffix}`)).trim();
      const useDefault = answer === "" && options.default !== undefined;
      const value = useDefault ? (options.default as number) : Number(answer);
      if ((answer === "" && !useDefault) || Number.isNaN(value)) {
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
