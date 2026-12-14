/** Editable filter list shared by the filterable single-choice prompts. */

import { applyEdit, type EditState, renderEdit, startEdit } from "./edit.ts";
import { PromptCancelledError } from "./errors.ts";
import { keypresses } from "./keys.ts";
import { isCancel } from "./navigate.ts";
import type { PromptOptions } from "./reader.ts";
import { finishList, renderRows, windowStart } from "./screen.ts";

/** Behaviour of the interactive filter list. */
export interface FilterListConfig<T extends string> {
  readonly message: string;
  readonly options: PromptOptions;
  /** Maximum matches drawn at once. */
  readonly limit: number;
  readonly matches: (query: string) => readonly T[];
  /** Hint drawn when nothing matches; return undefined to hide it. */
  readonly emptyHint?: (query: string) => string | undefined;
  /**
   * Called on Enter with the query and the highlighted match.
   *
   * Return the answer to accept, or undefined to stay in the list.
   */
  readonly accept: (query: string, match: T | undefined) => T | string | undefined;
  /** Called on Tab; return the query to complete to, or undefined to keep it. */
  readonly complete?: (match: T | undefined, found: readonly T[]) => string | undefined;
}

/**
 * Run the interactive filter list: typing edits the query, arrows move the
 * highlight, Tab (when configured) completes and Enter accepts.
 */
export const filterList = async <T extends string>(
  config: FilterListConfig<T>,
): Promise<T | string> => {
  const output = config.options.output ?? process.stdout;
  let edit: EditState = startEdit();
  let index = 0;
  let drawn = 0;

  const render = (): void => {
    const found = config.matches(edit.value);
    const hint = found.length === 0 ? config.emptyHint?.(edit.value) : undefined;
    const start = windowStart(index, found.length, config.limit);
    drawn = renderRows(output, [
      `${config.message} ${renderEdit(edit)}`,
      ...found
        .slice(start, start + config.limit)
        .map((choice, at) => `${start + at === index ? "❯" : " "} ${choice}`),
      ...(hint === undefined ? [] : [hint]),
      ...(found.length > config.limit ? [`  … ${found.length - config.limit} more`] : []),
    ]);
  };

  render();
  for await (const key of keypresses(config.options)) {
    if (isCancel(key)) {
      finishList(output, drawn, `${config.message} (cancelled)`);
      throw new PromptCancelledError();
    }
    if (key.type === "enter") {
      const found = config.matches(edit.value);
      const answer = config.accept(edit.value, found[index]);
      if (answer !== undefined) {
        finishList(output, drawn, `${config.message} ${answer}`);
        return answer;
      }
      continue;
    }
    if (key.type === "tab" && config.complete !== undefined) {
      const found = config.matches(edit.value);
      const query = config.complete(found[index], found);
      if (query !== undefined) {
        edit = startEdit(query);
        index = 0;
      }
    } else {
      const next = applyEdit(edit, key);
      if (next !== edit) {
        edit = next;
        index = 0;
      } else if (key.type === "up" || key.type === "down") {
        const count = config.matches(edit.value).length;
        if (count > 0) index = (index + (key.type === "up" ? -1 : 1) + count) % count;
      } else {
        continue;
      }
    }
    render();
  }

  finishList(output, drawn, `${config.message} (cancelled)`);
  throw new PromptCancelledError();
};
