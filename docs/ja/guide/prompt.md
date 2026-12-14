# プロンプト

`@buicl/full/prompt` は Node.js の `readline` を使った `text` / `confirm` / `select` / `checkbox` / `number` / `password` に加えて `autocomplete` / `multiline` / `date` / `search` / `editor` を提供します。TTY は必須ではありません。標準入力・標準出力のほか、テスト用のストリームにも差し替えられます。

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

- 空入力で `default` があればそれを返す
- `validate` は問題があればエラーメッセージを返し、再入力を促す

## `confirm(message, options?)`

`y` / `yes` / `n` / `no` を受け付けます。空入力は `default`（既定 `false`）です。

## `select(message, choices, options?)`

選ばれた値を返します。TTY では ↑/↓ と Enter で選べ、パイプでは番号入力にフォールバックします（範囲外や数字以外は再入力）。`choices` が空だと `RangeError` です。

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

選ばれた値をすべて返します。TTY では ↑/↓ で移動、Space で切替、`a` で全切替、Enter で確定。パイプでは空白かカンマ区切りの番号（`1 3`）で、空入力は `defaults` を使います。結果は入力順ではなく選択肢の順です。`min` / `max` や `validate` に反すると再入力を促し、`choices` が空、または `defaults` が範囲外なら `RangeError` です。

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

## `autocomplete(message, choices, options?)`

```ts
interface AutocompleteOptions {
  allowCustom?: boolean; // 一致しなくても自由入力を許す（既定 false）
  caseSensitive?: boolean; // 既定 false
  limit?: number; // 一度に出す候補数（既定 8）
  input?: Readable;
  output?: Writable;
}

const env = await autocomplete("環境", ["dev", "staging", "prod"] as const);
```

TTY では入力で候補を絞り、↑/↓ で移動、Tab で補完、Enter で確定します。パイプでは前方一致で照合し、`allowCustom` なら一致しない行をそのまま返します。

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

部分一致で候補を絞り込んで 1 つ選びます。TTY では入力で絞り込み、↑/↓ で移動、Enter で確定し、選択行が見えるようにスクロールします。パイプでは番号付き一覧に対して番号か、一意に決まる部分一致文字列を受け付けます。`choices` が空だと `RangeError` です。

## `multiline(message, options?)`

```ts
interface MultilineOptions {
  end?: string; // 終端行（既定 "."）
  default?: string;
  input?: Readable;
  output?: Writable;
}

const body = await multiline("本文");
```

終端行まで読みます。1 行以上入力後の EOF はキャンセルではなく確定なので、`printf 'a\nb\n' | prompt` も動きます。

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

`YYYY-MM-DD` を受け付け、存在しない日付（`2024-02-30`）や範囲外は再入力を促します。
