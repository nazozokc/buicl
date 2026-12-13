# プロンプト

`@buicl/full/prompt` は Node.js の `readline` を使った `text` / `confirm` / `select` / `checkbox` / `number` / `password` を提供します。TTY は必須ではありません。標準入力・標準出力のほか、テスト用のストリームにも差し替えられます。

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

- 空入力で `default` があればそれを返す
- `validate` は問題があればエラーメッセージを返し、再入力を促す

## `confirm(message, options?)`

`y` / `yes` / `n` / `no` を受け付けます。空入力は `default`（既定 `false`）です。

## `select(message, choices, options?)`

番号付きの選択肢を出し、選ばれた値を返します。範囲外や数字以外は再入力を促します。`choices` が空だと `RangeError` です。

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

番号付きの選択肢をチェックボックスとして出し、選ばれた値をすべて返します。入力は空白かカンマ区切りの番号（`1 3`）で、空入力は `defaults` を使います。結果は入力順ではなく選択肢の順です。`min` / `max` や `validate` に反すると再入力を促し、`choices` が空、または `defaults` が範囲外なら `RangeError` です。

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

- 空入力で `default` があればそれを返す
- 数値以外、`integer` が true のときの小数、`min`/`max` の範囲外は再入力を促す
- `validate` は数値化後の値を受け取り、エラーメッセージを返すと再入力を促す

## `password(message, options?)`

```ts
interface PasswordPromptOptions {
  mask?: string; // 既定 "*"
  validate?: (value: string) => string | undefined | Promise<string | undefined>;
  input?: Readable;
  output?: Writable;
}
```

TTY では入力を隠します。1 文字ごとに `mask` を表示し、Backspace も効き、終了後は raw mode を元に戻します。TTY でない場合（パイプ・テスト）はマスクなしの通常の行読みにフォールバックします。Ctrl-C・Ctrl-D・入力終了は `PromptCancelledError` になります。

## キャンセル

入力終了や Ctrl-C は `PromptCancelledError` になります。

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

連続したプロンプトは入力ストリームごとに状態を共有するので、パイプ経由でも 2 問目以降の入力を取りこぼしません。
