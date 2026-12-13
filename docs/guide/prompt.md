# Prompts

`eazcli/prompt` provides `text` / `confirm` / `select` built on Node.js `readline`. A TTY is not required: you can swap the streams for stdin/stdout, for example in tests.

```ts
import { confirm, select, text } from "eazcli/prompt";

const name = await text("名前", { default: "Ada" });
const proceed = await confirm("続けますか？"); // 既定は No
const mode = await select("モード", ["fast", "safe"] as const); // "fast" | "safe"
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

## Cancellation

End of input or Ctrl-C raises `PromptCancelledError`.

```ts
import { PromptCancelledError, text } from "eazcli/prompt";

try {
  const name = await text("名前");
} catch (error) {
  if (error instanceof PromptCancelledError) {
    // ユーザーが中断した
  }
}
```

Consecutive prompts share state per input stream, so even over a pipe you don't lose the input for the second and later questions.
