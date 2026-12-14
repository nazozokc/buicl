/** Filterable list prompt: pick one choice by substring search. */

import { filterList } from "./filter.ts";
import { isInteractive } from "./keys.ts";
import { type PromptOptions, withInterface } from "./reader.ts";

export interface SearchOptions extends PromptOptions {
  /** Compare case-sensitively. Defaults to false. */
  readonly caseSensitive?: boolean;
  /** Maximum matches drawn at once. Defaults to 8. */
  readonly limit?: number;
}

/** Case folding used by the filter, honouring `caseSensitive`. */
const matcher =
  (caseSensitive: boolean) =>
    (choice: string, query: string): boolean => {
      const normalize = (value: string): string => (caseSensitive ? value : value.toLowerCase());
      return normalize(choice).includes(normalize(query));
    };

/** Numbered fallback used when the streams are not interactive. */
const searchNumbered = <T extends string>(
  message: string,
  choices: readonly T[],
  matches: (query: string) => readonly T[],
  options: PromptOptions,
): Promise<T> =>
  withInterface(options, async (question, output) => {
    for (;;) {
      const rows = choices.map((choice, index) => `  ${index + 1}) ${choice}`);
      output.write(`${message}\n${rows.join("\n")}\n`);

      const answer = (await question("Search: ")).trim();
      if (/^\d+$/.test(answer)) {
        const index = Number(answer) - 1;
        if (index >= 0 && index < choices.length) return choices[index] as T;
        output.write(`Choose a number from 1 to ${choices.length}.\n`);
        continue;
      }

      const found = matches(answer);
      if (found.length === 1) return found[0] as T;
      if (found.length === 0) output.write(`No match for "${answer}".\n`);
      else output.write(`Matches ${found.join(", ")}. Be more specific.\n`);
    }
  });

/**
 * Filter `choices` by substring and return the selected one.
 *
 * On a terminal, typing narrows the list, arrows move and Enter selects. Over a
 * pipe, answer with a number or a substring that matches exactly one choice.
 */
export const search = async <const T extends string>(
  message: string,
  choices: readonly T[],
  options: SearchOptions = {},
): Promise<T> => {
  if (choices.length === 0) {
    throw new RangeError("search requires at least one choice");
  }

  const includes = matcher(options.caseSensitive ?? false);
  const matches = (query: string): readonly T[] =>
    choices.filter((choice) => includes(choice, query));

  if (!isInteractive(options)) return searchNumbered(message, choices, matches, options);

  const limit = options.limit ?? 8;
  if (!Number.isInteger(limit) || limit < 1) {
    throw new RangeError(`search limit must be a positive integer, received ${limit}`);
  }

  const answer = await filterList<T>({
    message,
    options,
    limit,
    matches,
    emptyHint: () => "  no match",
    accept: (_query, choice) => choice,
  });
  return answer as T;
};
