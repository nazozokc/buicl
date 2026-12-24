# コマンド

## `defineCli(config)`

CLI 全体を宣言し、`Cli` を返します。

```ts
interface CliConfig<G extends Args = Args> {
  name: string;
  version?: string;
  description?: string;
  examples?: readonly (readonly [string, string])[]; // [実行例, 説明]（ルートの help / manpage）
  globals?: G; // 全コマンド共通のオプション
  commands?: Record<string, Command> | ((cmd: CommandFactory<G>) => Record<string, Command>);
  hooks?: {
    beforeRun?: (ctx: RunContext<G>) => void | Promise<void>;
    afterRun?: (ctx: RunContext<G>) => void | Promise<void>;
    onError?: (error: unknown, io: IO) => number | undefined | Promise<number | undefined>;
  };
  footer?: readonly string[]; // ルートヘルプの末尾に出す行
  run?: (ctx: RunContext<G>) => void | number | Promise<void | number>; // サブコマンドなしで実行
  defaultCommand?: string; // サブコマンドなしのとき委譲するコマンド
  messages?: Partial<Messages>; // 表示文言の差し替え（i18n）
}
```

`commands` が関数のとき、`globals` が束縛された `command` が引数として渡されます。これを通して宣言したコマンドは `run` の `values` にグローバルオプションが現れます。[共通オプション](/ja/guide/globals) を参照。

返り値の `Cli` は次のメソッドを持ちます。

| メソッド | 役割 |
| --- | --- |
| `run(argv?, { io? })` | 1 回分の実行。終了コードを `Promise<number>` で返す |
| `help(path?, { color? })` | 指定パスのヘルプを文字列で返す純関数 |
| `completion(shell)` | bash / zsh / fish / powershell の補完スクリプト |
| `manpage(options?)` | CLI 全体を 1 ページの roff で返す |

## `command(declaration)`

1 つのコマンドを宣言します。`commands` に入れて木を組みます。

```ts
interface CommandDeclaration<A> {
  description?: string;
  args?: A;
  aliases?: readonly string[]; // 別名。パスは正規名に解決される
  commands?:
    | Record<string, Command>
    | ((cmd: CommandFactory<A>) => Record<string, Command>); // ネストしたサブコマンド
  hidden?: boolean; // ヘルプ一覧に出さない
  deprecated?: boolean | string; // 使用時に警告（文字列は理由）
  examples?: readonly (readonly [string, string])[]; // [実行例, 説明]
  run?: (ctx: RunContext<A>) => void | number | Promise<void | number>;
}
```

`run` が数値を返すと、それがそのまま終了コードになります。何も返さなければ 0 です。

```ts
const clean = command({
  description: "remove build output",
  run: ({ io }) => {
    io.stdout("removed dist\n");
    return 0;
  },
});
```

## ネストとエイリアス

`commands` は何階層でもネストできます。`aliases` を付けると別名でも呼べますが、`RunContext.path` に入るのは正規名です。

```ts
const cli = defineCli({
  name: "notes",
  commands: {
    tag: command({
      aliases: ["t"],
      description: "manage tags",
      commands: {
        add: command({
          args: { name: arg.positional() },
          run: ({ values, path }) => {
            // path は ["tag", "add"]（"t add" と呼んでも同じ）
          },
        }),
      },
    }),
  },
});
```

## hidden と examples

- `hidden: true` のコマンドはヘルプ・補完・manpage の一覧から消えますが、実行はできます
- `examples` はコマンドのヘルプに表示されます。`defineCli` の `examples` はルートのヘルプと manpage に出ます

```ts
const deploy = command({
  description: "deploy the app",
  hidden: true,
  examples: [["deploy --env prod", "deploy to production"]],
  run: () => {},
});
```

## フック

`defineCli({ hooks })` は 1 回の実行を囲みます。

| フック | タイミング |
| --- | --- |
| `beforeRun` | パースと検証の後、`run` の前 |
| `afterRun` | `run` の後。**コマンドが例外を投げても実行される** |
| `onError` | 例外時。数値を返すと既定のエラー表示と終了コードを置き換える |

```ts
const cli = defineCli({
  name: "app",
  hooks: {
    beforeRun: ({ path }) => console.error(`running ${path.join(" ")}`),
    onError: (error, io) => {
      io.stderr(`custom: ${String(error)}\n`);
      return 1;
    },
  },
});
```

## ルートの挙動

- ルートやグループに `run` がなく、引数なしで呼ばれると、ヘルプを **stderr** に出して終了コード 1
- `--help` / `help <command>` は stdout にヘルプを出して 0
- `--version` はバージョンを出して 0（未宣言なら空行）

`footer` はルートヘルプの末尾にそのまま並びます。

## デフォルトコマンドとルートの run

```ts
defineCli({
  name: "app",
  defaultCommand: "serve", // `app` も `app 3000` も serve に入る
  commands: {
    serve: command({ args: { port: arg.positional({ required: false }) }, run: () => {} }),
  },
});

defineCli({
  name: "app",
  run: ({ io }) => io.stdout("nothing to do\n"), // 引数なしの `app` はこれを実行
  commands: { sub: command({ run: () => {} }) },
});
```

- `defaultCommand` は直下の子を指す必要があり、存在しなければ定義時に throw
- デフォルトコマンドのオプションはルートでも受け付けられる（`app --port 3000` は `app serve --port 3000` として解釈される。短オプションやバンドルも同様）
- `run` と `defaultCommand` は併用できない（これも定義時エラー）
- `--help` / `--version` が優先され、デフォルトコマンドではなくルートのヘルプ/バージョンを出す
- ルートの `run` が見るのは共通オプションの値だけ。ルートは positional を持たない

## 親コマンドのオプションを継承する

`commands` が関数のとき、子のファクトリには親の引数（親が継承したものも含む）が束縛されます。パーサがマージするので、親のオプションはサブコマンドの前でも後でも使えます。

```ts
const remote = command({
  args: { verbose: arg.count({ short: "v" }) },
  commands: (cmd) => ({
    add: cmd({
      args: { url: arg.positional() },
      run: ({ values }) => {
        values.verbose; // 親から来た number
      },
    }),
  }),
});
```

- positional は継承できない（子を持つ親はそもそも positional を宣言できない）
- 子が継承したオプション（や short）を再宣言すると定義時に throw
- ヘルプでは `INHERITED OPTIONS:` に分けて表示され、`globals` とは別扱い

## 非推奨のコマンド

コマンドに `deprecated: true` または `deprecated: "use new"` を付けます。そのコマンド、またはその配下のコマンドを実行すると、経路上の非推奨コマンドごとに 1 回 stderr へ警告し、ヘルプには `(deprecated)` が付きます。`hidden` とは独立で、`hidden` は一覧から消し、`deprecated` は注記するだけです。
