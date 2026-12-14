/** Filterable prompt that accepts a choice or, optionally, free text. */

import { filterList } from "./filter.ts";
import { isInteractive } from "./keys.ts";
import { text } from "./line.ts";
import type { PromptOptions } from "./reader.ts";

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

  const limit = options.limit ?? 8;
  if (!Number.isInteger(limit) || limit < 1) {
    throw new RangeError(`autocomplete limit must be a positive integer, received ${limit}`);
  }

  return filterList<T>({
    message,
    options,
    limit,
    matches: (query) => choices.filter((choice) => matches(choice, query)),
    emptyHint: (query) => (query === "" ? undefined : "  no match"),
    accept: (query, choice) => choice ?? (allowCustom ? query : undefined),
    complete: (choice, found) => choice ?? found[0],
  });
};
