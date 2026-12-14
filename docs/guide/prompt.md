# Prompts

`@buicl/full/prompt` provides `text` / `confirm` / `select` / `checkbox` / `number` / `password` plus `autocomplete` / `multiline` / `date` / `search` / `editor`, built on Node.js `readline`. A TTY is not required: you can swap the streams for stdin/stdout, for example in tests.

```ts
import {
  autocomplete,
  checkbox,
  confirm,
  date,
  editor,
  multiline,
  number,
  password,
  search,
  select,
  text,
} from "@buicl/full/prompt";

const name = await text("名前", { default: "Ada" });
const proceed = await confirm("続けますか？"); // 既定は No
const mode = await select("モード", ["fast", "safe"] as const); // "fast" | "safe"
const tags = await checkbox("タグ", ["a", "b", "c"] as const, { defaults: [1] }); // ("a" | "b" | "c")[]
const port = await number("ポート", { min: 1, max: 65535, default: 8080 }); // number
const token = await password("トークン"); // TTY ではマスクされる
```

## `text(message, options?)`

```ts
interface TextPromptOptions {
  default?: string;
  validate?: (value: string) => string | undefined | Promise<string | undefined>;
  input?: Readable;
  output?: Writable;
}
```

- Empty input returns `default` when one is set
- `validate` returns an error message when there is a problem and asks for input again

## `confirm(message, options?)`

Accepts `y` / `yes` / `n` / `no`. Empty input uses `default` (which defaults to `false`). On a terminal one key is enough (`y` / `n`, Enter for the default, Ctrl-C / Escape / Ctrl-D to cancel); over a pipe the answer is read as a line.

## `select(message, choices, options?)`

```ts
interface SelectOptions<T extends string = string> {
  initial?: T; // choice selected first (default: first enabled)
  disabled?: readonly T[]; // shown but skipped
  limit?: number; // rows drawn at once (default: all)
  loop?: boolean; // wrap at the ends (default: true)
  input?: Readable;
  output?: Writable;
}
```

Returns the selected value. On a TTY navigate with ↑/↓ (or `j`/`k`), Home/End (or `g`/`G`), PageUp/PageDown and Enter; `q`, Escape or Ctrl-D cancels. Over a pipe it falls back to numbered input (out-of-range, non-numeric or disabled answers ask again). An empty `choices` array, a list with every choice disabled, an unknown or disabled `initial`, or a `limit` below 1 throws `RangeError`.

## `checkbox(message, choices, options?)`

```ts
interface CheckboxOptions<T extends string = string> {
  defaults?: readonly number[]; // 1-based indices checked when the answer is empty
  min?: number;
  max?: number;
  validate?: (values: readonly T[]) => string | undefined | Promise<string | undefined>;
  disabled?: readonly T[]; // shown but impossible to select
  limit?: number; // rows drawn at once (default: all)
  input?: Readable;
  output?: Writable;
}
```

Returns every selected value. On a TTY: ↑/↓ (or `j`/`k`) move, Space toggles, `a` toggles every enabled choice, Enter confirms. Over a pipe, answers are numbers separated by spaces or commas (`1 3`); an empty answer uses `defaults`. The result follows the choice order, not the typed order. `min` / `max` and `validate` ask again when violated; an empty `choices` array, an out-of-range default, a default pointing at a disabled choice, or a `limit` below 1 throws `RangeError`.

## `number(message, options?)`

```ts
interface NumberPromptOptions {
  default?: number;
  min?: number;
  max?: number;
  integer?: boolean; // 既定 true
  validate?: (value: number) => string | undefined | Promise<string | undefined>;
  input?: Readable;
  output?: Writable;
}
```

- Empty input returns `default` when one is set
- Only plain decimal notation is accepted (`-0.5`, `1e3`); hex literals (`0x10`), `Infinity` and other non-numbers ask again
- Fractions when `integer` is true, and values outside `min`/`max`, ask again
- `validate` receives the parsed number and asks again when it returns an error message

## `password(message, options?)`

```ts
interface PasswordPromptOptions {
  mask?: string; // 既定 "*"
  validate?: (value: string) => string | undefined | Promise<string | undefined>;
  input?: Readable;
  output?: Writable;
}
```

On a TTY the input is hidden: each character echoes `mask`, Backspace erases one character, Ctrl-U clears the line, and raw mode is restored afterwards. Arrow keys and other escape sequences are ignored. When the input is not a terminal (pipe, tests) it falls back to a plain line read without masking. Ctrl-C, Ctrl-D or end of input raises `PromptCancelledError`.

## Cancellation

End of input, Ctrl-C, Ctrl-D or Escape (list prompts) raises `PromptCancelledError`. Interactive lists are erased and print `(cancelled)` before the error is thrown, and rows wrap to the terminal width without leaving residue on redraw.

```ts
import { PromptCancelledError, text } from "@buicl/full/prompt";

try {
  const name = await text("名前");
} catch (error) {
  if (error instanceof PromptCancelledError) {
    // ユーザーが中断した
  }
}
```

Consecutive prompts share state per input stream, so even over a pipe you don't lose the input for the second and later questions.

## `autocomplete(message, choices, options?)`

```ts
interface AutocompleteOptions {
  allowCustom?: boolean; // accept free text when nothing matches (default false)
  caseSensitive?: boolean; // default false
  limit?: number; // suggestions drawn at once (default 8)
  match?: "prefix" | "substring"; // how typed text matches (default "prefix")
  input?: Readable;
  output?: Writable;
}

const env = await autocomplete("環境", ["dev", "staging", "prod"] as const);
```

On a TTY, typing filters the list, ↑/↓ move, Tab completes and Enter accepts. The query line supports cursor editing: ←/→, Home/End, Delete, Ctrl-A/E/U/W/K. Over a pipe, the line is matched by prefix (or substring); with `allowCustom` an unmatched line is returned as-is.

## `search(message, choices, options?)`

```ts
interface SearchOptions {
  caseSensitive?: boolean; // 既定 false
  limit?: number; // 一度に描画する一致数（既定 8）
  input?: Readable;
  output?: Writable;
}

const env = await search("環境", ["development", "staging", "production"] as const);
```

部分一致で候補を絞り込んで 1 つ選びます。TTY では入力で絞り込み、↑/↓ で移動、Enter で確定し、選択行が見えるようにスクロールします。入力行は ←/→、Home/End、Delete、Ctrl-A/E/U/W/K でカーソル編集できます。パイプでは番号付き一覧に対して番号か、一意に決まる部分一致文字列を受け付けます。`choices` が空だと `RangeError` です。

## `multiline(message, options?)`

```ts
interface MultilineOptions {
  end?: string; // terminator line (default ".")
  default?: string;
  input?: Readable;
  output?: Writable;
}

const body = await multiline("本文");
```

Reads lines until the terminator. End of input after at least one line finishes the value instead of cancelling, so `printf 'a\nb\n' | prompt` works.

## `editor(message, options?)`

```ts
interface EditorOptions {
  command?: string; // 既定: $VISUAL ?? $EDITOR
  default?: string;
  extension?: string; // 一時ファイルの拡張子（既定 ".txt"）
  end?: string; // エディタが無いときの multiline 終端（既定 "."）
  validate?: (value: string) => string | undefined | Promise<string | undefined>;
  input?: Readable;
  output?: Writable;
}

const body = await editor("本文", { default: "# タイトル\n" });
```

`$VISUAL` / `$EDITOR`（または `command`）で一時ファイルを編集し、内容を返します。コマンドは空白で分割され、シェルは介しません。エディタが無い環境では `multiline` にフォールバックします。末尾の改行は 1 つだけ取り除かれ、`validate` が問題を返すとその内容でエディタを開き直します。

## `date(message, options?)`

```ts
interface DatePromptOptions {
  default?: Date;
  min?: Date;
  max?: Date;
  validate?: (value: Date) => string | undefined | Promise<string | undefined>;
  input?: Readable;
  output?: Writable;
}

const when = await date("日付", { min: new Date(2024, 0, 1) });
```

Accepts `YYYY-MM-DD`, rejects impossible dates (`2024-02-30`) and out-of-range values, and asks again.
