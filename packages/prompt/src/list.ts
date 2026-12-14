/** Key-driven list prompts: select one choice or check several. */

import type { Writable } from "node:stream";
import { PromptCancelledError } from "./errors.ts";
import { isInteractive, keypresses } from "./keys.ts";
import { edgeIndex, isCancel, navigateIndex } from "./navigate.ts";
import { type PromptOptions, withInterface } from "./reader.ts";
import { finishList, renderRows, windowStart } from "./screen.ts";

/**
 * Draw the visible window of a choice list.
 *
 * @returns the number of physical rows drawn, for the next `finishList`.
 */
const drawChoices = (
  output: Writable | undefined,
  message: string,
  choices: readonly string[],
  index: number,
  limit: number,
  decorate: (choice: string, at: number) => string,
  extra: readonly string[] = [],
): number => {
  const start = windowStart(index, choices.length, limit);
  return renderRows(output, [
    message,
    ...choices.slice(start, start + limit).map((choice, at) => {
      const absolute = start + at;
      return `${absolute === index ? "❯" : " "} ${decorate(choice, absolute)}`;
    }),
    ...(choices.length > limit ? [`  … ${choices.length - limit} more`] : []),
    ...extra,
  ]);
};

/** Erase the drawn list, write the cancellation summary and abort. */
function cancel(output: Writable | undefined, drawn: number, message: string): never {
  finishList(output, drawn, `${message} (cancelled)`);
  throw new PromptCancelledError();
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
    drawn = drawChoices(output, message, choices, index, limit, (choice) =>
      disabled.has(choice) ? `${choice} (disabled)` : choice,
    );
  };

  render();
  for await (const key of keypresses(options)) {
    if (isCancel(key) || (key.type === "char" && key.value === "q")) {
      cancel(output, drawn, message);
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

  cancel(output, drawn, message);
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
    drawn = drawChoices(
      output,
      message,
      choices,
      index,
      limit,
      (choice, at) =>
        `${selected.has(at) ? "[x]" : "[ ]"} ${disabled.has(choice) ? `${choice} (disabled)` : choice}`,
      problem === undefined ? [] : [problem],
    );
  };

  render();
  for await (const key of keypresses(options)) {
    if (isCancel(key) || (key.type === "char" && key.value === "q")) {
      cancel(output, drawn, message);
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

  cancel(output, drawn, message);
};
