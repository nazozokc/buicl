# 共通オプション

`defineCli` の `globals` に置いたオプションは、ルートを含む全コマンドでパースされます。`commands` をビルダーにすると、引数の `cmd` は `globals` を束縛した `command` になるので、`run` の `values` にもグローバル値が型付けされます。

```ts
import { arg, defineCli } from "@buicl/full";

const cli = defineCli({
  name: "notes",
  globals: {
    json: arg.boolean({ description: "print raw JSON" }),
    verbose: arg.boolean({ short: "v" }),
  },
  commands: (cmd) => ({
    list: cmd({
      args: { limit: arg.number({ default: 20 }) },
      run: ({ values, io }) => {
        // values.limit: number
        // values.json: boolean | undefined
        // values.verbose: boolean | undefined
        io.stdout(`${values.limit}${values.json === true ? " json" : ""}\n`);
      },
    }),
  }),
});
```

## 規則

- グローバルに置けるのは**オプションだけ**。位置引数は `defineCli` の時点で例外
- コマンド固有の引数との key / short / long / `--no-` 衝突は `defineCli` 時に例外
- ヘルプとシェル補完にも自動で現れる
- パース自体は `defineCli` の `globals` が行う。ビルダーは型を `run` に流すだけ

`commands` は普通のオブジェクトでも構いません。その場合もランタイムではグローバルが渡りますが、ビルダーを通さず宣言したコマンドの `values` には型として現れません。

```ts
const cli = defineCli({
  name: "demo",
  globals: { json: arg.boolean() },
  commands: {
    // values.json は型に出ない
    plain: command({ run: ({ values }) => {} }),
  },
});
```

グローバルは**全**コマンドに効きます。1 つのサブツリーだけで共有したいオプションは、親コマンドの `commands` ビルダーを使ってください: [親コマンドのオプションを継承する](/ja/guide/commands#親コマンドのオプションを継承する)。
