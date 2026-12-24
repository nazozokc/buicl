# はじめに

buicl はゼロ依存・型安全な CLI ツールキットです。コマンドツリーを一度宣言すれば、パース・検証・ヘルプ・終了コードはすべてその宣言から導出されます。

## 要件

- Node.js 22 以上
- ESM のみ（`"type": "module"`）

## インストール

```sh
pnpm add @buicl/full
```

npm / yarn / bun でも同じパッケージ名で入ります。

`@buicl/mini` はコア機能のみを含むビルドです。宣言・パース・ルーティング・ヘルプ・終了コードを提供し、プロンプト・設定・補完・manpage は含みません。

## 最小の CLI

```ts
import { arg, command, defineCli, main } from "@buicl/full";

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

`values.name` は `string`、`values.loud` は `boolean | undefined` と推論されます。宣言を変えれば型もヘルプも追従します。

## 実行する

```console
$ greet hello world
hello world
$ greet hello world -l
HELLO WORLD
$ greet hello
✗ missing required argument '<name>'
Run `greet help` for usage.
$ greet --help
greet 0.1.0
...
$ greet --version
0.1.0
```

`main(cli)` は `cli.run()` が返した終了コードを `process.exitCode` に代入します。`process.exit` は呼ばないので、バッファされた出力も flush されます。

## 次に読む

- コマンドの宣言とネスト: [コマンド](/ja/guide/commands)
- 引数の型と検証: [引数](/ja/guide/arguments)
- ヘルプ・終了コード・エラー: [ヘルプとエラー](/ja/guide/help-and-errors)
