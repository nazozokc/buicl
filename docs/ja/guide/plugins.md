# プラグイン

プラグインは CLI の宣言に寄与するただのオブジェクトです。ディスクから読み込まれることも、動的に import されることもありません。並べるのは自分自身なので、ツールキットはゼロ依存のまま、core はファイルシステムに触れません。

```ts
import { arg, command, defineCli } from "@buicl/full";
import type { Plugin } from "@buicl/full";

const plugin: Plugin = {
  name: "greet",
  setup: () => ({
    commands: {
      greet: command({
        args: { name: arg.positional({ required: false }) },
        run: ({ values, io }) => io.stdout(`hello ${values.name ?? "world"}\n`),
      }),
    },
  }),
};

const cli = defineCli({ name: "demo", plugins: [plugin] });
```

## プラグインを宣言する

`plugins` は `defineCli` に渡す宣言の配列です。配列順に実行されます。

- `name` は一意である必要があります。重複は定義時に例外になります。
- `requires` は、このプラグインより先に宣言されている必要があるプラグイン名の一覧です。順序は並べ替えられません。後ろにある、または存在しないプラグインを要求すると定義時に例外になります。
- `setup` はツリーのコンパイル前に一度だけ、同期的に呼ばれます。書かれたままの宣言と、`pluginSettings` のうちそのプラグインの節を受け取ります。
- `setup` が返したものが寄与（contribution）です。何も返さなくても構いません。

プラグインごとの設定はアプリ側から渡します:

```ts
const cli = defineCli(
  { name: "demo", plugins: [plugin] },
  { pluginSettings: { greet: { style: "fancy" } } },
);
```

`@buicl/full` の `defineCli` も同じ第 2 引数を受け取ります。core 自身は設定を読み込まないので、`@buicl/full/config` で読み込んだオブジェクトを渡してください。

`definePlugin<G, S>()` を使うと、その設定の節が `setup` で型付きになります:

```ts
import type { Args } from "@buicl/full";
import { definePlugin } from "@buicl/full";

const greet = definePlugin<Args, { style: "plain" | "fancy" }>({
  name: "greet",
  setup: ({ settings }) => ({
    footer: [`greeting style: ${settings.style}`],
  }),
});
```

`command()` と同じく、戻り値では型引数が消去されます。返るのは `Plugin<G>` なので、`CliConfig.plugins` にそのまま渡せます。

## 定義時の寄与

| フィールド | 効果 |
| --- | --- |
| `globals` | CLI 全体のオプションを追加。他の引数テーブルとキーが衝突したらエラー。 |
| `commands` | コマンドを追加。またはグローバルオプションを受け取るビルダー。宣言側の同名コマンドが優先される。 |
| `messages` | 文言の上書き。CLI のものへキー単位でマージ。 |
| `footer` | ルートヘルプ末尾に行を追加。 |
| `complete` | CLI の補完プロバイダの後に連鎖する。 |
| `manpage` | manpage レンダラ。最後の寄与が結線済みのものに勝つ。 |
| `validate` | コンパイル後に `PluginCliInfo` を受け取って検証。throw で CLI を拒否。 |
| `runtime` | `setup` で組み立てる実行時フック。設定に依存する挙動向け。 |

プラグイン同士では、`commands` / `messages` / `manpage` は後のものが勝ちます。`footer` は連結され、`complete` は順に連鎖し、`runtime` フックも順に合成されます。`globals` は暗黙に上書きせず、キーの重複はエラーです。コマンドビルダーは全プラグイン適用後に呼ばれるので、実行時にはプラグイン由来のグローバルも見えます（型は従来どおり消去されます）。

`validate` が見るのは生の宣言ではなくコンパイル済みのツリーです:

```ts
const strict: Plugin = {
  name: "strict",
  setup: () => ({
    validate: (cli) => {
      if (!cli.commands.some((entry) => entry.path[0] === "serve")) {
        throw new Error("the serve command is required");
      }
    },
  }),
};
```

throw した内容は `buicl: plugin '<name>': <message>` に包まれます。

`Cli.plugins` は適用されたプラグイン名の一覧です。validator と manpage レンダラが見るのは `PluginCliInfo` で、CLI の globals・footer・default command・examples に加えて、各コマンドの path・description・aliases・hidden/非推奨フラグ・examples・`run` の有無を持ちます。

## 実行時のフック

| フック | タイミング | 備考 |
| --- | --- | --- |
| `beforeParse` | `argv` のパース前（`__complete` プロトコルも含む） | 新しい `argv` を返す。何も返さなければそのまま。プラグイン順に連鎖。 |
| `afterParse` | パース成功後、help/version 処理の前 | 通常のパース経路のみ（`help <command>` と `__complete` は手前で return）。差し替えた `ParsedInvocation` を返せる。解決済みのコマンドは変更不可。`path` は表示用メタデータ。 |
| `beforeRun` | コマンドの前 | アプリのフックが最初、次にプラグイン順。 |
| `afterRun` | コマンドの後（throw 時も） | `RunOutcome`（`{ result }` または `{ error }`）を受け取る。プラグインは逆順、最後にアプリのフック。途中で throw しても全フックを実行し、最初の失敗を再 throw する。 |
| `onError` | パースまたは実行が throw した時 | アプリのフックが最初、次にプラグイン順。最初に返した終了コードが勝つ。 |

`beforeParse` はエイリアスや引数の正規化に使えます:

```ts
const alias: Plugin = {
  name: "alias",
  runtime: {
    beforeParse: (argv) => (argv[0] === "hi" ? ["greet", ...argv.slice(1)] : undefined),
  },
};
```

`afterParse` は既定値の注入や呼び出しの拒否に使えます:

```ts
const defaults: Plugin = {
  name: "defaults",
  runtime: {
    afterParse: (invocation) => ({
      ...invocation,
      values: { ...invocation.values, name: invocation.values.name ?? "world" },
    }),
  },
};
```

## 補完と manpage

補完プロバイダは順に問い合わされ、候補は連結して重複除去されます。throw したプロバイダは飛ばされ、残りは寄与し続けます。

manpage の寄与はコンパイル済み CLI の `PluginCliInfo` 射影を受け取り、`@buicl/full` が結線したレンダラを置き換えます。

## 型の限界

プラグインの `globals` と `commands` は、`CommandMap` とまったく同じように型レベルでは消去されます。実行時には値が存在しますが、`run` 関数が見る型は宣言から決まります。プラグインが足したグローバルを読むときはキャストするか、プラグイン自身が型付きのヘルパを公開してください。`definePlugin` は `setup` の中の設定の型を付けるだけで、返るプラグインは `Plugin<G>` のままです。

## 関連

- [設定ファイル](/ja/guide/config)
- [設計方針](/ja/guide/design)
