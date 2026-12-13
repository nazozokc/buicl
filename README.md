# eazcli

ゼロ依存・型安全な CLI ツールキット。コマンドツリーを一度宣言すれば、パース・検証・ヘルプ・終了コードはすべてその宣言から導出される。

```ts
import { arg, command, defineCli, main } from "eazcli";

const cli = defineCli({
  name: "greet",
  version: "0.1.0",
  description: "greet someone",
  commands: {
    hello: command({
      description: "greet one person",
      args: {
        name: arg.positional({ description: "who to greet" }),
        loud: arg.boolean({ short: "l", description: "shout" }),
      },
      run: ({ values, io }) => {
        const greeting = `hello ${values.name}`;
        io.stdout(`${values.loud === true ? greeting.toUpperCase() : greeting}\n`);
      },
    }),
  },
});

await main(cli);
```

```console
$ greet hello world
hello world
$ greet hello world -l
HELLO WORLD
$ greet hello
✗ missing required argument '<name>'
Run `greet help` for usage.
```

## 特徴

- **ランタイム依存ゼロ** — Node 標準のみ。`node:util` の `parseArgs` も使わない（サブコマンド・短オプション束・`--no-x` を扱えないため）
- **宣言が唯一の真実** — 型推論・パース・検証・ヘルプが同じ宣言から出る
- **`run()` は終了コードを返すだけ** — `process.exit` を呼ばない。テストにモックが要らない
- **ヘルプは純関数** — `cli.help()` が文字列を返すので、テスト・ドキュメント生成・manpage 生成に使い回せる
- **共通オプションを型付きで合成** — `withGlobals()` を挟むと、`run` の `values` にグローバル値まで現れる
- **manpage を生成** — `cli.manpage()` が CLI 全体を1ページの roff として返す
- **定義時に落ちる** — short 重複、予約名、`required` と `default` の矛盾、可変長位置引数の位置などは `import` 時点で例外
- **日本語と絵文字の幅を測る** — East Asian Width と結合文字を自前実装。`padEnd` による列ズレがない

## インストール

```sh
pnpm add eazcli
```

Node 22 以上。ESM のみ。

## クイックスタート

```ts
import { arg, command, defineCli, main } from "eazcli";

const cli = defineCli({
  name: "notes",
  version: "1.0.0",
  description: "keep notes from the terminal",
  commands: {
    add: command({
      description: "add a note",
      args: {
        text: arg.positional({ description: "note body" }),
        tags: arg.string({ short: "t", multiple: true, description: "tag, repeatable" }),
        mode: arg.oneOf(["append", "replace"], { default: "append", description: "write mode" }),
      },
      run: ({ values, io }) => {
        // values.tags: string[] | undefined
        // values.mode: "append" | "replace"
        io.stdout(`saved ${values.text} (${values.mode})\n`);
      },
    }),
    list: command({
      description: "list notes",
      args: { limit: arg.number({ short: "n", min: 1, max: 500 }) },
      run: ({ values, io }) => {
        io.stdout(`${values.limit ?? 20} notes\n`);
      },
    }),
  },
});

await main(cli);
```

## API

### `defineCli(config)`

```ts
interface CliConfig<G extends Args = Args> {
  name: string;
  version?: string;
  description?: string;
  args?: G; // 全コマンド共通のオプション
  commands?: Record<string, Command>;
  hooks?: {
    beforeRun?: (ctx: RunContext<G>) => void | Promise<void>;
    afterRun?: (ctx: RunContext<G>) => void | Promise<void>;
    onError?: (error: unknown, io: IO) => number | undefined | Promise<number | undefined>;
  };
  footer?: readonly string[]; // ルートヘルプの末尾に出す行
}
```

返り値の `Cli` は `run(argv?, { io? })`、`help(path?, { color? })`、`completion(shell)`、`manpage(options?)` を持つ。

### `command(declaration)`

```ts
interface CommandDeclaration<A> {
  description?: string;
  args?: A;
  aliases?: readonly string[]; // 別名。パスは正規名に解決される
  commands?: Record<string, Command>; // ネストしたサブコマンド
  hidden?: boolean; // ヘルプ一覧に出さない
  examples?: readonly (readonly [string, string])[]; // [実行例, 説明]
  run?: (ctx: RunContext<A>) => void | number | Promise<void | number>;
}
```

`run` が数値を返すと、それがそのまま終了コードになる。

### `withGlobals(globals)`

共通オプションの型を `run` に流し込むファクトリを返す。実際の合成は `defineCli` の `args` が行うため、同じ表を両方に渡す。

```ts
const globals = { json: arg.boolean() } as const;
const cmd = withGlobals(globals);

const cli = defineCli({
  name: "demo",
  args: globals,
  commands: {
    list: cmd({
      run: ({ values }) => {
        // values.json: boolean | undefined
      },
    }),
  },
});
```

`withGlobals` を通さず `command()` で宣言した場合もランタイムではグローバルが渡るが、`values` の型には現れない。

### 引数ビルダー

| ビルダー                          | 値の型                          | CLI 表記                   |
| --------------------------------- | ------------------------------- | -------------------------- |
| `arg.string({...})`               | `string` / `string[]`           | `--name <value>`           |
| `arg.number({...})`               | `number` / `number[]`           | `--name <value>`（数値検証） |
| `arg.boolean({...})`              | `boolean`                       | `--name` / `--no-name`     |
| `arg.oneOf([...], {...})`         | `"a" \| "b"`                    | `--name <value>`（列挙検証） |
| `arg.positional({...})`           | `string` / `string[]`           | `<file>` / `[<file>...]`   |

共通オプション: `description`、`short`、`multiple`、`required`、`default`。
`number` は `min` / `max`、`oneOf` は `choices` を持つ。`boolean` は `negatable: false` で `--no-` を禁止できる。

キーは **camelCase**、フラグは **kebab-case** に自動変換される（`dryRun` → `--dry-run`）。

### `Values<typeof args>`

```ts
const args = {
  file: arg.positional(),                          // 必須 → string
  out: arg.string(),                               // 任意 → string | undefined
  port: arg.number({ default: 8080 }),             // → number
  mode: arg.oneOf(["dev", "prod"], { default: "dev" }), // → "dev" | "prod"
  tags: arg.string({ multiple: true }),            // → string[] | undefined
  rest: arg.positional({ multiple: true }),        // → string[]
};
```

`default` があれば出力型から `undefined` が消える。位置引数は `required: false` のときだけ任意になる。

### 共通オプション

`defineCli` の `args` に置いたオプションは、ルートを含む全コマンドでパースされる。`withGlobals()` に同じ表を渡すと、`run` の `values` にグローバル値まで型付けされる。

```ts
import { arg, defineCli, withGlobals } from "eazcli";

const globals = {
  json: arg.boolean({ description: "print raw JSON" }),
  verbose: arg.boolean({ short: "v" }),
} as const;

const cmd = withGlobals(globals);

const cli = defineCli({
  name: "notes",
  args: globals,
  commands: {
    list: cmd({
      args: { limit: arg.number({ default: 20 }) },
      run: ({ values, io }) => {
        // values.limit: number
        // values.json: boolean | undefined
        // values.verbose: boolean | undefined
        io.stdout(`${values.limit}${values.json === true ? " json" : ""}\n`);
      },
    }),
  },
});
```

- グローバルに置けるのはオプションだけ。positional は定義時に例外
- コマンド固有の引数との key / short / long / `--no-` 衝突は `defineCli` 時に例外
- ヘルプとシェル補完にも自動で現れる

### `RunContext`

```ts
interface RunContext<A> {
  values: Values<A>;        // コマンド固有 + 共通オプション（withGlobals 利用時）
  positionals: string[];    // 宣言していない残りの位置引数
  rest: string[];           // `--` 以降
  path: string[];           // 例: ["tag", "add"]
  io: IO;                   // stdout/stderr/env/color
  cli: { name; version?; description? };
}
```

### シェル補完

`cli.completion(shell)` は bash / zsh / fish 向けの補完スクリプトを返す。スクリプトを標準出力に出して、各シェルの起動設定から読み込める。

```sh
# bash（例: ~/.bashrc）
eval "$(my-cli completion bash)"
# zsh は生成結果を補完ディレクトリに保存して compinit から読み込む
my-cli completion zsh > ~/.zsh/completions/_my-cli
```

コマンド内からは `RunContext.completion(shell)` を利用できる。`fish` を含む対応シェル名は `SUPPORTED_SHELLS` と `Shell` 型で公開する。

### manpage

`cli.manpage()` は CLI 全体を1ページの roff として返す。`--help` と同じ宣言から生成され、現在時刻には依存しない。

```ts
const page = cli.manpage({
  section: 1,
  date: "2026-12-13",
  source: "notes 1.0.0",
});
```

生成結果はビルドスクリプトや専用サブコマンドから標準出力に出す。

```ts
process.stdout.write(cli.manpage());
```

- `section` / `date` / `source` / `manual` / `includeHidden` を指定できる
- `date` を省略すると空になり、出力は決定論的
- グローバルオプションはルートに1回、各コマンド固有のオプションはその `.SS` セクションにだけ出る
- hidden コマンドは既定で除外

### JSON / XDG 設定

設定ローダは `eazcli/config` サブパスから読み込むため、設定を使わない CLI ではファイルシステム API をロードしない。既定では `$XDG_CONFIG_HOME/<app>/config.json`（未設定なら `~/.config/<app>/config.json`）を読み、ファイルがなければ `defaults` を返す。明示した `file` は存在必須で、相対パスは `cwd` 基準。JSON の不正や読み込み失敗は `ConfigError`。

```ts
import { loadConfig } from "eazcli/config";

const { data, path } = loadConfig({
  app: "my-cli",
  defaults: { color: "auto", limit: 20 },
  validate(value) {
    // アプリ固有の検証を行い、型を絞り込む
    if (typeof value !== "object" || value === null) throw new Error("expected an object");
    return value as { color: string; limit: number };
  },
});
```

`findUp(name, from?)` は祖先ディレクトリを探す独立したユーティリティであり、`loadConfig` の自動検索には使われない。

### 対話プロンプト

`eazcli/prompt` は Node.js の `readline` を使った `text` / `confirm` / `select` を提供する。TTY は必須ではなく、標準入力・標準出力のほか、テストなどでストリームを差し替えられる。入力終了や Ctrl-C は `PromptCancelledError` になる。

```ts
import { confirm, select, text } from "eazcli/prompt";

const name = await text("名前", { default: "Ada" });
const proceed = await confirm("続けますか？"); // 既定は No
const mode = await select("モード", ["fast", "safe"] as const); // "fast" | "safe"
```

`text` の `validate` は問題があればエラーメッセージを返し、再入力を促す。`select` も範囲外の番号では再入力を促す。

## パース規則

| 書き方              | 意味                                                 |
| ------------------- | ---------------------------------------------------- |
| `--name value`      | 値を取る（次のトークンがフラグ形でなければ消費）     |
| `--name=value`      | 値を取る（空文字も有効）                             |
| `--no-name`         | boolean を `false` に（`negatable: false` なら拒否） |
| `-n value`          | 短オプション                                         |
| `-n=value`          | 短オプション + インライン値                          |
| `-nvalue`           | 値を取る短オプションの密着値                         |
| `-abc`              | boolean の束。値必須オプションは最後に置ける         |
| `-33.86`            | 既知の short でなければ位置引数（負の緯度など）      |
| `--`                | 以降はすべて `rest`                                  |

未知のフラグは Levenshtein 距離で候補を提示する。

## エラーと終了コード

| 種類                                       | 終了コード |
| ------------------------------------------ | ---------- |
| 成功                                       | 0          |
| `UsageError`（呼び方の誤り）               | 2          |
| それ以外の例外                             | 1          |
| `--help` / `--version` / `help <command>`  | 0          |

`UsageError` に `hint` を渡すと、メッセージの下にそのまま表示される。`onError` フックを定義すると、報告と終了コードを丸ごと差し替えられる。

## テスト

`eazcli/testing` の `captureIO()` を渡すだけで、`process` に触れずに統合テストが書ける。

```ts
import { captureIO } from "eazcli/testing";

const capture = captureIO();
const code = await cli.run(["hello", "world"], { io: capture.io });

expect(code).toBe(0);
expect(capture.stdout()).toBe("hello world\n");
```

## 設計方針

- **プラグイン機構は持たない。** 拡張点はフックだけ。依存グラフを浅く保つため
- **`process` に触れるのは `createIO()` と `main()` だけ。** それ以外は純関数（設定ローダは明示的なサブパス API）
- **JSON 設定は `eazcli/config` に分離。** YAML/TOML パーサは「ゼロ依存」と両立しないため同梱しない
- **定義時の検証を優先する。** 実行して初めて分かる誤りを減らす

## 開発

```sh
pnpm typecheck   # tsc --noEmit
pnpm test        # vitest
pnpm lint        # biome
pnpm build       # tsdown (ESM + d.ts)
node examples/otenki.ts --help   # 同梱サンプル
```

## ロードマップ

- v0.2 — ✅ シェル補完の生成（bash / zsh / fish）、JSON + XDG の設定ローダ
- v0.3 — ✅ `node:readline` ベースのプロンプト（text / confirm / select）
- v0.4 — ✅ 共通オプション（`cli.args`）の型付き合成、manpage 生成
- それ以降 — 未定

## ライセンス

MIT
