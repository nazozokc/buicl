# Prompts

`@buicl/full/prompt` provides `text` / `confirm` / `select` / `checkbox` / `number` / `password` built on Node.js `readline`. A TTY is not required: you can swap the streams for stdin/stdout, for example in tests.

```ts
import { checkbox, confirm, number, password, select, text } from "@buicl/full/prompt";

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

Accepts `y` / `yes` / `n` / `no`. Empty input uses `default` (which defaults to `false`).

## `select(message, choices, options?)`

Shows numbered choices and returns the selected value. Out-of-range or non-numeric input asks again. An empty `choices` array throws `RangeError`.

## `checkbox(message, choices, options?)`

```ts
interface CheckboxOptions<T extends string = string> {
  defaults?: readonly number[]; // 空入力時にチェックする 1 始まりの番号
  min?: number;
  max?: number;
  validate?: (values: readonly T[]) => string | undefined | Promise<string | undefined>;
  input?: Readable;
  output?: Writable;
}
```

Shows numbered choices as checkboxes and returns every selected value. Answers are numbers separated by spaces or commas (`1 3`); an empty answer uses `defaults`. The result follows the choice order, not the typed order. `min` / `max` and `validate` ask again when violated; an empty `choices` array or an out-of-range default throws `RangeError`.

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
- Non-numeric input, fractions when `integer` is true, and values outside `min`/`max` ask again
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

On a TTY the input is hidden: each character echoes `mask`, Backspace works, and raw mode is restored afterwards. When the input is not a terminal (pipe, tests) it falls back to a plain line read without masking. Ctrl-C, Ctrl-D or end of input raises `PromptCancelledError`.

## Cancellation

End of input or Ctrl-C raises `PromptCancelledError`.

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
