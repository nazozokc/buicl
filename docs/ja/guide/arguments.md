# 引数

引数は `arg` ビルダーで宣言します。戻り値は単なるオブジェクト（spec）なので、手書きの spec とビルダーが返す値には互換性があります。

## ビルダー

| ビルダー | 値の型 | CLI 表記 |
| --- | --- | --- |
| `arg.string({...})` | `string` / `string[]` | `--name <value>` |
| `arg.number({...})` | `number` / `number[]` | `--name <value>`（数値検証） |
| `arg.boolean({...})` | `boolean` | `--name` / `--no-name` |
| `arg.oneOf([...], {...})` | `"a" \| "b"` | `--name <value>`（列挙検証） |
| `arg.positional({...})` | `string` / `string[]` | `<file>` / `[<file>...]` |

`arg.oneOf` には `arg.enum` という別名もあります。

## 共通オプション

`description`、`short`、`multiple`、`required`、`default` はすべてのビルダーで共通です（`multiple` は位置引数以外では意味が異なる点に注意してください）。

- `number` は `min` / `max` を持つ
- `string` と `oneOf` は `choices` を持つ（`oneOf` は第 1 引数で指定）
- `boolean` は `negatable: false` で `--no-` を禁止できる

キーは **camelCase**、フラグは **kebab-case** に自動変換されます（`dryRun` → `--dry-run`）。

```ts
const args = {
  out: arg.string({ short: "o", description: "output file" }),
  port: arg.number({ default: 8080, min: 1, max: 65535 }),
  mode: arg.oneOf(["dev", "prod"], { default: "dev" }),
  force: arg.boolean({ negatable: false }),
  files: arg.positional({ multiple: true }),
};
```

## `Values<typeof args>`

宣言から `values` の型が導出されます。

```ts
const args = {
  file: arg.positional(),                          // 必須 → string
  out: arg.string(),                               // 任意 → string | undefined
  port: arg.number({ default: 8080 }),              // → number
  mode: arg.oneOf(["dev", "prod"], { default: "dev" }), // → "dev" | "prod"
  tags: arg.string({ multiple: true }),             // → string[] | undefined
  rest: arg.positional({ multiple: true }),         // → string[]
};
```

規則:

- `default` があれば出力型から `undefined` が消える
- `required: true` も同様に必須になる
- 位置引数は `required: false` のときだけ任意。`multiple` の位置引数は常に配列（最低 `[]`）
- `multiple: true` は値の配列になる
- `choices` 付きの string はリテラル union に絞られる

## パース規則

| 書き方 | 意味 |
| --- | --- |
| `--name value` | 値を取る（フラグ形式でなければ消費し、負数も値として扱う） |
| `--name=value` | 値を取る（空文字も有効） |
| `--no-name` | boolean を `false` に（`negatable: false` なら拒否） |
| `-n value` | 短オプション |
| `-n=value` | 短オプション + インライン値 |
| `-nvalue` | 値を取る短オプションの密着値 |
| `-abc` | boolean の束。値必須オプションは最後に置ける |
| `-33.86` | 既知の short でなければ位置引数（負の緯度など） |
| `--` | 以降はすべて `rest` |

未知のフラグは Levenshtein 距離で近い候補を提示します。

```console
$ app --prot 8080
✗ unknown option '--prot' — did you mean '--port'?
Run `app help` for usage.
```

## 位置引数の扱い

- 宣言した位置引数は宣言順に消費される
- 宣言した位置引数を超えたトークンは `RunContext.positionals` に入る
- `multiple` の位置引数は最後にしか置けない（定義時に例外）
- `--` 以降は解釈せず `RunContext.rest` に入る

## パススルー

`passthrough: true` を付けたコマンドは、未知のオプションをエラーにせず受け取ります。別のプログラムへフラグを転送するラッパー向けです。

```ts
const run = command({
  passthrough: true,
  run: ({ passthrough }) => {
    // passthrough: ["--unknown", "-x", "--flag=1"]
  },
});
```

- 未知の long / short オプションは、入力順のまま `RunContext.passthrough` に入る
- 単独の `--foo` は次のトークンを消費しない。`--foo=bar` は 1 トークンのまま
- 未知の short 束は丸ごと残す（`-vz`）。中の既知の boolean は適用しない
- 未知のコマンド名は従来どおりエラー
- `--` 以降は `RunContext.rest` のままで、`passthrough` とは別

## カウンタフラグ

`arg.count()` は繰り返されたスイッチを数値にします。表記を問わず、1 回ごとに 1 加算します: `-vvv`、`--verbose --verbose`、その混在。

```ts
const args = { verbose: arg.count({ short: "v" }) };
// -v      → 1
// -vvv    → 3
// (なし)  → 0
```

値は常に数値（既定 `0`）なので、`values.verbose` は `number | undefined` ではなく `number` です。カウンタは negatable ではありません。

## カスタム値型

`arg.custom({ parse })` は各出現に対して自前のパーサを実行します。値の型は `parse` の戻り値から推論されます。

```ts
const args = {
  url: arg.custom({ parse: (raw) => new URL(raw), placeholder: "url" }),
  ids: arg.custom({ parse: (raw) => Number(raw), multiple: true }),
};
// values.url: URL | undefined
// values.ids: number[] | undefined
```

- 例外は `InvalidValueError` になり、メッセージが理由として残る
- `placeholder` はヘルプに表示される（`--url <url>`）
- 他の spec と違い、これは**直列化できません**（関数を持つため）。プレーンオブジェクトという原則の唯一の例外

## 値のバリデーション

| Spec | 追加の検証 |
| --- | --- |
| `string` | `min` / `max`（文字数）、`pattern`（`RegExp`） |
| `number` | `min` / `max` |
| `positional` | `choices`、`min` / `max`（文字数） |

矛盾（`min > max`）、自身の制限外の default、`pattern` / `choices` を満たさない default は定義時に throw します。

## 環境変数フォールバック

コマンドラインで指定されなかったオプションは環境変数から読めます:

```ts
const args = {
  port: arg.number({ env: "PORT" }),
  token: arg.string({ env: ["APP_TOKEN", "TOKEN"] }),
  debug: arg.boolean({ env: "DEBUG" }),
};
```

- 優先順位: **コマンドライン > 環境変数 > デフォルト**
- 複数名は順に試し、最初に設定されているものが勝つ
- boolean は `1/true/yes/on` と `0/false/no/off` を受け付ける
- 数値、choices、文字数制限、カスタムパーサはトークンとまったく同じように適用される
- 不正な環境変数値はサイレントに無視せず、使用エラーになる
- ヘルプには `[env: NAME]` と表示される

## 非推奨・非表示の引数

```ts
const args = {
  old: arg.string({ deprecated: "use --new" }),
  internal: arg.boolean({ hidden: true }),
};
```

- 非推奨オプションを使うと stderr に 1 回警告し、ヘルプには `(deprecated)` が付く
- `hidden` はヘルプ（と補完）から外すが、パースは継続する
- コマンドにも `deprecated` を指定できる。詳しくは [コマンド](/ja/guide/commands)
