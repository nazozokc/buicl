# 共通オプション

`defineCli` の `args` に置いたオプションは、ルートを含む全コマンドでパースされます。`withGlobals()` に同じ表を渡すと、`run` の `values` にグローバル値まで型付けされます。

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

## 規則

- グローバルに置けるのは**オプションだけ**。positional は `defineCli` / `withGlobals` の時点で例外
- コマンド固有の引数との key / short / long / `--no-` 衝突は `defineCli` 時に例外
- ヘルプとシェル補完にも自動で現れる
- パース自体は `defineCli` の `args` が行う。`withGlobals` は型を `run` に流すだけ

`withGlobals` を通さず `command()` で宣言した場合もランタイムではグローバルが渡りますが、`values` の型には現れません。

```ts
const cli = defineCli({
  name: "demo",
  args: { json: arg.boolean() },
  commands: {
    // values.json は型に出ない
    plain: command({ run: ({ values }) => {} }),
    // values.json が型に出る
    typed: cmd({ run: ({ values }) => {} }),
  },
});
```
