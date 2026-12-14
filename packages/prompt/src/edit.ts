/** Cursor editing shared by the filterable list prompts. */

import type { Key } from "./keys.ts";

/** Text plus a code-unit cursor that always sits on a grapheme boundary. */
export interface EditState {
  readonly value: string;
  readonly cursor: number;
}

let segmenterInstance: Intl.Segmenter | undefined;

/** The grapheme segmenter, built on first use. */
const segmenter = (): Intl.Segmenter =>
  (segmenterInstance ??= new Intl.Segmenter(undefined, { granularity: "grapheme" }));

/** Grapheme boundaries of `value`, ascending, starting at 0 and ending at its length. */
const boundaries = (value: string): number[] => {
  const offsets = [0];
  for (const { index, segment } of segmenter().segment(value)) {
    offsets.push(index + segment.length);
  }
  return offsets;
};

/** Boundary just before `cursor`, or `cursor` itself at the start. */
const previous = (value: string, cursor: number): number => {
  let at = 0;
  for (const offset of boundaries(value)) {
    if (offset >= cursor) break;
    at = offset;
  }
  return at;
};

/** Boundary just after `cursor`, or `cursor` itself at the end. */
const next = (value: string, cursor: number): number => {
  for (const offset of boundaries(value)) {
    if (offset > cursor) return offset;
  }
  return cursor;
};

/** Start of the word before `cursor`, skipping trailing whitespace first. */
const wordStart = (value: string, cursor: number): number => {
  let at = cursor;
  while (at > 0 && /\s/u.test(value.charAt(at - 1))) at--;
  while (at > 0 && !/\s/u.test(value.charAt(at - 1))) at--;
  return at;
};

/** Edit state with the cursor at the end of `value`. */
export const startEdit = (value = ""): EditState => ({ value, cursor: value.length });

/** Apply one keypress to `state`; keys the editor does not handle leave it unchanged. */
export const applyEdit = (state: EditState, key: Key): EditState => {
  const { value, cursor } = state;
  const before = value.slice(0, cursor);
  const after = value.slice(cursor);

  switch (key.type) {
    case "char":
      return { value: `${before}${key.value}${after}`, cursor: cursor + key.value.length };
    case "space":
      return { value: `${before} ${after}`, cursor: cursor + 1 };
    case "backspace": {
      const at = previous(value, cursor);
      return at === cursor ? state : { value: value.slice(0, at) + after, cursor: at };
    }
    case "delete": {
      const at = next(value, cursor);
      return at === cursor ? state : { value: before + value.slice(at), cursor };
    }
    case "left": {
      const at = previous(value, cursor);
      return at === cursor ? state : { value, cursor: at };
    }
    case "right": {
      const at = next(value, cursor);
      return at === cursor ? state : { value, cursor: at };
    }
    case "home":
      return cursor === 0 ? state : { value, cursor: 0 };
    case "end":
      return cursor === value.length ? state : { value, cursor: value.length };
    case "control":
      if (key.key === "a") return { value, cursor: 0 };
      if (key.key === "e") return { value, cursor: value.length };
      if (key.key === "u") return { value: after, cursor: 0 };
      if (key.key === "k") return { value: before, cursor };
      if (key.key === "w") {
        const at = wordStart(value, cursor);
        return { value: value.slice(0, at) + after, cursor: at };
      }
      return state;
    default:
      return state;
  }
};

/** `value` with a cursor marker at `cursor`, for redrawn list prompts. */
export const renderEdit = (state: EditState): string =>
  `${state.value.slice(0, state.cursor)}▏${state.value.slice(state.cursor)}`;
