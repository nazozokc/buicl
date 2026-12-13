# プロンプト

`eazcli/prompt` は Node.js の `readline` を使った `text` / `confirm` / `select` を提供します。TTY は必須ではありません。標準入力・標準出力のほか、テスト用のストリームにも差し替えられます。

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

- 空入力で `default` があればそれを返す
- `validate` は問題があればエラーメッセージを返し、再入力を促す

## `confirm(message, options?)`

`y` / `yes` / `n` / `no` を受け付けます。空入力は `default`（既定 `false`）です。

## `select(message, choices, options?)`

番号付きの選択肢を出し、選ばれた値を返します。範囲外や数字以外は再入力を促します。`choices` が空だと `RangeError` です。

## キャンセル

入力終了や Ctrl-C は `PromptCancelledError` になります。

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

連続したプロンプトは入力ストリームごとに状態を共有するので、パイプ経由でも 2 問目以降の入力を取りこぼしません。
