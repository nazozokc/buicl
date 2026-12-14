/** Line-based prompts: text, yes/no, choice, checkbox, number and friends. */

import { applyEdit, type EditState, renderEdit, startEdit } from "./edit.ts";
import { PromptCancelledError } from "./errors.ts";
import { isInteractive, keypresses, type Key } from "./keys.ts";
import { type PromptOptions, withInterface } from "./reader.ts";
import { finishList, renderRows, windowStart } from "./screen.ts";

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

/** A key that aborts the prompt. */
const isCancel = (key: Key): boolean =>
  key.type === "cancel" || key.type === "escape" || (key.type === "control" && key.key === "d");

/** Move `index` by `delta`, skipping rows rejected by `enabled`. */
const moveIndex = (
  index: number,
  delta: number,
  count: number,
  enabled: (at: number) => boolean,
  loop: boolean,
): number => {
  let at = index;
  for (let tries = 0; tries < count; tries++) {
    at += delta;
    if (at < 0) {
      if (!loop) return index;
      at = count - 1;
    } else if (at >= count) {
      if (!loop) return index;
      at = 0;
    }
    if (enabled(at)) return at;
  }
  return index;
};

/** First (or last) enabled row. */
const edgeIndex = (count: number, enabled: (at: number) => boolean, fromEnd: boolean): number => {
  if (fromEnd) {
    for (let at = count - 1; at >= 0; at--) if (enabled(at)) return at;
  } else {
    for (let at = 0; at < count; at++) if (enabled(at)) return at;
  }
  return 0;
};

/**
 * Apply a navigation key to `index`.
 *
 * Returns the new index, or undefined when the key is not a navigation key.
 */
const navigateIndex = (
  key: Key,
  index: number,
  count: number,
  page: number,
  enabled: (at: number) => boolean,
  loop: boolean,
): number | undefined => {
  if (key.type === "up") return moveIndex(index, -1, count, enabled, loop);
  if (key.type === "down") return moveIndex(index, 1, count, enabled, loop);
  if (key.type === "pageup") return moveIndex(index, -page, count, enabled, loop);
  if (key.type === "pagedown") return moveIndex(index, page, count, enabled, loop);
  if (key.type === "home") return edgeIndex(count, enabled, false);
  if (key.type === "end") return edgeIndex(count, enabled, true);
  if (key.type === "char") {
    if (key.value === "k") return moveIndex(index, -1, count, enabled, loop);
    if (key.value === "j") return moveIndex(index, 1, count, enabled, loop);
    if (key.value === "g") return edgeIndex(count, enabled, false);
    if (key.value === "G") return edgeIndex(count, enabled, true);
  }
  return undefined;
};

export interface SelectOptions<T extends string = string> extends PromptOptions {
  /** Choice selected before the first key. Defaults to the first enabled choice. */
  readonly initial?: T;
  /** Choices shown but skipped by navigation. */
  readonly disabled?: readonly T[];
  /** Maximum choices drawn at once. Defaults to all of them. */
  readonly limit?: number;
  /** Wrap around at the ends. Defaults to true. */
  readonly loop?: boolean;
}

/** Numbered fallback used when the streams are not interactive. */
const selectNumbered = <T extends string>(
  message: string,
  choices: readonly T[],
  options: SelectOptions<T>,
  disabled: ReadonlySet<string>,
): Promise<T> =>
  withInterface(options, async (question, output) => {
    for (;;) {
      output.write(
        `${message}\n${choices
          .map(
            (choice, index) =>
              `  ${index + 1}) ${choice}${disabled.has(choice) ? " (disabled)" : ""}`,
          )
          .join("\n")}\n`,
      );
      const answer = (await question("Choice: ")).trim();
      const index = Number(answer) - 1;
      if (/^\d+$/.test(answer) && index >= 0 && index < choices.length) {
        const choice = choices[index] as T;
        if (!disabled.has(choice)) return choice;
        output.write(`Choice ${answer} is disabled.\n`);
        continue;
      }
      output.write(`Choose a number from 1 to ${choices.length}.\n`);
    }
  });

/**
 * Present choices and return the selected one.
 *
 * On a terminal the list is navigable with the arrow keys (or `j`/`k`) and
 * Enter; over a pipe it falls back to numbered input.
 */
export const select = async <const T extends string>(
  message: string,
  choices: readonly T[],
  options: SelectOptions<T> = {},
): Promise<T> => {
  if (choices.length === 0) {
    throw new RangeError("select requires at least one choice");
  }
  const disabled = new Set<string>(options.disabled ?? []);
  const enabled = (at: number): boolean => {
    const choice = choices[at];
    return choice !== undefined && !disabled.has(choice);
  };
  if (!choices.some((_, at) => enabled(at))) {
    throw new RangeError("select requires at least one enabled choice");
  }
  const limit = options.limit ?? choices.length;
  if (!Number.isInteger(limit) || limit < 1) {
    throw new RangeError(`select limit must be a positive integer, received ${limit}`);
  }
  const loop = options.loop ?? true;
  let index = edgeIndex(choices.length, enabled, false);
  if (options.initial !== undefined) {
    const at = choices.indexOf(options.initial);
    if (at < 0) throw new RangeError(`select initial "${options.initial}" is not a choice`);
    if (!enabled(at)) throw new RangeError(`select initial "${options.initial}" is disabled`);
    index = at;
  }

  if (!isInteractive(options)) return selectNumbered(message, choices, options, disabled);

  const output = options.output ?? process.stdout;
  let drawn = 0;

  const render = (): void => {
    const start = windowStart(index, choices.length, limit);
    drawn = renderRows(output, [
      message,
      ...choices.slice(start, start + limit).map((choice, at) => {
        const absolute = start + at;
        const marker = absolute === index ? "❯" : " ";
        return `${marker} ${disabled.has(choice) ? `${choice} (disabled)` : choice}`;
      }),
      ...(choices.length > limit ? [`  … ${choices.length - limit} more`] : []),
    ]);
  };

  render();
  for await (const key of keypresses(options)) {
    if (isCancel(key) || (key.type === "char" && key.value === "q")) {
      finishList(output, drawn, `${message} (cancelled)`);
      throw new PromptCancelledError();
    }
    if (key.type === "enter") {
      const choice = choices[index];
      if (choice === undefined || disabled.has(choice)) continue;
      finishList(output, drawn, `${message} ${choice}`);
      return choice;
    }
    const moved = navigateIndex(key, index, choices.length, limit, enabled, loop);
    if (moved === undefined) continue;
    index = moved;
    render();
  }

  finishList(output, drawn, `${message} (cancelled)`);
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
  /** Choices shown but impossible to select. */
  readonly disabled?: readonly T[];
  /** Maximum choices drawn at once. Defaults to all of them. */
  readonly limit?: number;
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
  disabled: ReadonlySet<string>,
): Promise<T[]> =>
  withInterface(options, async (question, output) => {
    for (;;) {
      const rows = choices.map(
        (choice, index) =>
          `  ${defaults.includes(index + 1) ? "[x]" : "[ ]"} ${index + 1}) ${choice}${disabled.has(choice) ? " (disabled)" : ""}`,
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
      if (indices.some((index) => disabled.has(choices[index] as string))) {
        output.write("Choose only enabled numbers.\n");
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
 * On a terminal: arrows (or `j`/`k`) move, Space toggles, `a` toggles all,
 * Enter confirms. Over a pipe: numbers separated by spaces or commas (`1 3`);
 * an empty answer uses `defaults`. The result follows the choice order.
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

  const disabled = new Set<string>(options.disabled ?? []);
  for (const index of defaults) {
    const choice = choices[index - 1];
    if (choice !== undefined && disabled.has(choice)) {
      throw new RangeError(`checkbox default ${index} is disabled`);
    }
  }

  const limit = options.limit ?? choices.length;
  if (!Number.isInteger(limit) || limit < 1) {
    throw new RangeError(`checkbox limit must be a positive integer, received ${limit}`);
  }

  if (!isInteractive(options)) {
    return checkboxNumbered(message, choices, defaults, options, disabled);
  }

  const enabled = (at: number): boolean => {
    const choice = choices[at];
    return choice !== undefined && !disabled.has(choice);
  };
  const output = options.output ?? process.stdout;
  const selected = new Set(defaults.map((index) => index - 1));
  let index = edgeIndex(choices.length, enabled, false);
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
    const start = windowStart(index, choices.length, limit);
    drawn = renderRows(output, [
      message,
      ...choices.slice(start, start + limit).map((choice, at) => {
        const absolute = start + at;
        const marker = absolute === index ? "❯" : " ";
        const box = selected.has(absolute) ? "[x]" : "[ ]";
        return `${marker} ${box} ${disabled.has(choice) ? `${choice} (disabled)` : choice}`;
      }),
      ...(choices.length > limit ? [`  … ${choices.length - limit} more`] : []),
      ...(problem === undefined ? [] : [problem]),
    ]);
  };

  render();
  for await (const key of keypresses(options)) {
    if (isCancel(key) || (key.type === "char" && key.value === "q")) {
      finishList(output, drawn, `${message} (cancelled)`);
      throw new PromptCancelledError();
    }
    if (key.type === "space") {
      if (enabled(index)) {
        if (selected.has(index)) selected.delete(index);
        else selected.add(index);
      }
      problem = undefined;
    } else if (key.type === "char" && key.value === "a") {
      if (choices.every((_, at) => !enabled(at) || selected.has(at))) {
        for (let at = 0; at < choices.length; at++) if (enabled(at)) selected.delete(at);
      } else {
        for (let at = 0; at < choices.length; at++) if (enabled(at)) selected.add(at);
      }
      problem = undefined;
    } else if (key.type === "enter") {
      const values = collect();
      if (options.min !== undefined && values.length < options.min) {
        problem = `Choose at least ${options.min}.`;
      } else if (options.max !== undefined && values.length > options.max) {
        problem = `Choose at most ${options.max}.`;
      } else {
        const rejected = await options.validate?.(values);
        if (rejected === undefined) {
          finishList(output, drawn, `${message} ${values.join(", ")}`.trimEnd());
          return values;
        }
        problem = rejected;
      }
    } else {
      const moved = navigateIndex(key, index, choices.length, limit, enabled, true);
      if (moved === undefined) continue;
      index = moved;
    }
    render();
  }

  finishList(output, drawn, `${message} (cancelled)`);
  throw new PromptCancelledError();
};

export interface AutocompleteOptions extends PromptOptions {
  /** Accept free text when nothing matches. Defaults to false. */
  readonly allowCustom?: boolean;
  /** Compare case-sensitively. Defaults to false. */
  readonly caseSensitive?: boolean;
  /** Maximum suggestions drawn at once. Defaults to 8. */
  readonly limit?: number;
  /** How typed text matches a choice. Defaults to "prefix". */
  readonly match?: "prefix" | "substring";
}

/**
 * Ask for text with suggestions from `choices`.
 *
 * On a terminal, typing filters the list; arrows move, Tab completes and Enter
 * accepts. Over a pipe, the line is matched by prefix (or substring).
 */
export const autocomplete = async <const T extends string>(
  message: string,
  choices: readonly T[],
  options: AutocompleteOptions = {},
): Promise<T | string> => {
  const allowCustom = options.allowCustom ?? false;
  const caseSensitive = options.caseSensitive ?? false;
  const match = options.match ?? "prefix";
  const normalize = (value: string): string => (caseSensitive ? value : value.toLowerCase());
  const matches = (choice: string, query: string): boolean => {
    const target = normalize(choice);
    const needle = normalize(query);
    return match === "substring" ? target.includes(needle) : target.startsWith(needle);
  };

  if (!isInteractive(options)) {
    const value = await text(`${message} (${choices.join(", ")})`, {
      ...options,
      validate: (answer) =>
        allowCustom || choices.some((choice) => matches(choice, answer))
          ? undefined
          : `Choose one of: ${choices.join(", ")}`,
    });
    // An exact answer wins over a longer choice that merely matches it.
    return (
      choices.find((choice) => normalize(choice) === normalize(value)) ??
      choices.find((choice) => matches(choice, value)) ??
      value
    );
  }

  const output = options.output ?? process.stdout;
  const limit = options.limit ?? 8;
  if (!Number.isInteger(limit) || limit < 1) {
    throw new RangeError(`autocomplete limit must be a positive integer, received ${limit}`);
  }
  let edit: EditState = startEdit();
  let index = 0;
  let drawn = 0;

  const filtered = (): readonly T[] => choices.filter((choice) => matches(choice, edit.value));

  const render = (): void => {
    const found = filtered();
    const start = windowStart(index, found.length, limit);
    drawn = renderRows(output, [
      `${message} ${renderEdit(edit)}`,
      ...found
        .slice(start, start + limit)
        .map((choice, at) => `${start + at === index ? "❯" : " "} ${choice}`),
      ...(found.length === 0 && edit.value !== "" ? ["  no match"] : []),
      ...(found.length > limit ? [`  … ${found.length - limit} more`] : []),
    ]);
  };

  render();
  for await (const key of keypresses(options)) {
    if (isCancel(key)) {
      finishList(output, drawn, `${message} (cancelled)`);
      throw new PromptCancelledError();
    }
    if (key.type === "enter") {
      const found = filtered();
      const choice = found[index];
      if (choice !== undefined || allowCustom) {
        const answer = choice ?? edit.value;
        finishList(output, drawn, `${message} ${answer}`);
        return answer;
      }
      continue;
    }
    if (key.type === "tab") {
      const found = filtered();
      const completion = found[index] ?? found[0];
      if (completion !== undefined) {
        edit = startEdit(completion);
        index = 0;
      }
    } else {
      const next = applyEdit(edit, key);
      if (next !== edit) {
        edit = next;
        index = 0;
      } else if (key.type === "up" || key.type === "down") {
        const count = filtered().length;
        if (count > 0) index = (index + (key.type === "up" ? -1 : 1) + count) % count;
      } else {
        continue;
      }
    }
    render();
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
