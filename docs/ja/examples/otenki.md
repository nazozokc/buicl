# otenki

`examples/otenki.ts` は buicl だけで書かれた小さな CLI です。位置引数、可変長位置引数、数値オプション、既定値付きの列挙、否定形、ネストしたグループを一通り使っています。

```ts
#!/usr/bin/env node
import { arg, command, defineCli, main, UsageError, withGlobals } from "@buicl/full";

const globals = { json: arg.boolean({ description: "print raw JSON" }) } as const;
const cmd = withGlobals(globals);

const cli = defineCli({
  name: "otenki",
  version: "0.3.2",
  description: "view weather for any place on earth from the terminal",
  args: globals,
  commands: {
    today: cmd({
      description: "current weather",
      args: {
        location: arg.positional({ multiple: true, description: "place name or lat lon pair" }),
      },
      run: ({ values, io }) => {
        const place = values.location.join(" ");
        if (values.json === true) {
          io.stdout(`${JSON.stringify({ place, weather: "sunny", celsius: 21 })}\n`);
          return;
        }
        io.stdout(`${place}: sunny, 21°C\n`);
      },
    }),
    weekly: cmd({
      description: "7 day forecast",
      args: {
        location: arg.positional({ multiple: true, description: "place name or lat lon pair" }),
      },
      run: ({ values, io }) => {
        const place = values.location.join(" ") || "(configured location)";
        io.stdout(`${place}: 7 days of sunshine\n`);
      },
    }),
    locate: command({
      description: "resolve a place name to latitude and longitude",
      args: {
        place: arg.positional({ description: "place name" }),
        all: arg.boolean({ description: "list every candidate" }),
        limit: arg.number({ short: "n", default: 1, min: 1, description: "how many candidates" }),
      },
      run: ({ values, io }) => {
        io.stdout(
          `${values.place} → 35.68, 139.76 (${values.all === true ? "all" : values.limit})\n`,
        );
      },
    }),
    cache: command({
      description: "manage the place name cache",
      args: { clear: arg.boolean({ description: "drop every cached lookup" }) },
      run: ({ values }) => {
        if (values.clear !== true) throw new UsageError("--clear を指定してください");
      },
    }),
    config: command({
      description: "inspect the configuration",
      commands: {
        show: command({
          description: "print the current configuration",
          run: ({ io }) => io.stdout("{}\n"),
        }),
      },
    }),
  },
  footer: ["Set a default location in $XDG_CONFIG_HOME/otenki/config.json."],
});

await main(cli);
```

## 見どころ

### グローバルオプション

```ts
const globals = { json: arg.boolean({ description: "print raw JSON" }) } as const;
const cmd = withGlobals(globals);
```

`defineCli({ args: globals })` がパースとヘルプを担当し、`withGlobals(globals)` が `values.json` の型を `run` に流します。`today` と `weekly` では `cmd()`、グローバルを使わない `locate` などでは `command()` を使っています。

### 可変長の位置引数

```ts
location: arg.positional({ multiple: true })
```

`values.location` は常に `string[]`（最低 `[]`）です。`"tokyo"` でも `"35.68 139.76"` でも同じ引数で受けて、`join(" ")` でまとめています。

### 既定値と検証

```ts
limit: arg.number({ short: "n", default: 1, min: 1 })
```

`values.limit` の型は `number`（`undefined` なし）。`min: 1` を下回るとパース時に `InvalidValueError` 相当のエラーになります。

### アプリ側のエラー

```ts
if (values.clear !== true) throw new UsageError("--clear を指定してください");
```

`UsageError` は終了コード 2 で報告され、`hint` を渡さなければ ``Run `otenki help` for usage.`` が続きます。

### ネストとフッター

`config show` は 2 階層のコマンドです。`footer` の行はルートヘルプの末尾に表示されます。

## 実行例

```console
$ node examples/otenki.ts today tokyo
tokyo: sunny, 21°C
$ node examples/otenki.ts today tokyo --json
{"place":"tokyo","weather":"sunny","celsius":21}
$ node examples/otenki.ts locate tokyo -n 3
tokyo → 35.68, 139.76 (3)
$ node examples/otenki.ts cache
✗ --clear を指定してください
Run `otenki help` for usage.
$ node examples/otenki.ts config show
{}
$ node examples/otenki.ts --help
```

ソースはリポジトリの [`examples/otenki.ts`](https://github.com/nazozokc/buicl/blob/main/packages/full/examples/otenki.ts) にあります。
