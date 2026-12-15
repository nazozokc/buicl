# ヘルプとエラー

## ヘルプ

`cli.help(path?, { color?, width? })` は文字列を返す純関数です。`process` にも時刻にも依存しないので、テスト・ドキュメント生成・manpage 生成に使い回せます。

```ts
const cli = defineCli({ name: "app", version: "1.0.0", commands: { /* ... */ } });

cli.help();              // ルート
cli.help(["tag", "add"]); // サブコマンド
cli.help([], { color: true }); // ANSI 装飾あり
cli.help([], { width: 60 });    // 60 セルで折り返す
```

長い説明は `width` セル（既定 80）で折り返します。東アジア幅で測るので、日本語や絵文字の桁も揃います。端末上では `--help` が端末幅を使います。

オプション行には `[default: ...]`、`[choices: ...]`、`(required)`、`[--no-...]` の否定形も付き、コマンド一覧には別名と非推奨が表示されます。

実行時は次のショートカットが使えます。

| 呼び方 | 出力 | 終了コード |
| --- | --- | --- |
| `--help` / `-h` | 現在のコマンドのヘルプ（stdout） | 0 |
| `help <command>` | 指定コマンドのヘルプ（stdout） | 0 |
| `--version` / `-V` | バージョン（stdout） | 0 |

`help` は、コマンドツリーに `help` というコマンドがない場合にのみルーティングされます。パスとして扱われるのは最初のオプションより前の語だけなので、`help tag --limit 5` は `tag` のヘルプを表示します。`footer` に並べた行はルートヘルプの末尾に出ます。

## エラークラス

| クラス | 意味 | 終了コード |
| --- | --- | --- |
| `UsageError` | 呼び方の誤り。`hint` を渡せる | 2 |
| `UnknownOptionError` | 存在しないオプション（`UsageError` の派生） | 2 |
| `UnknownCommandError` | 存在しないコマンド（`UsageError` の派生） | 2 |
| `InvalidValueError` | spec の検証に失敗した値（`UsageError` の派生） | 2 |
| それ以外の例外 | アプリのバグ・実行時エラー | 1 |

成功は 0 です。

```ts
import { UsageError } from "@buicl/full";

throw new UsageError("--clear を指定してください", {
  hint: "app cache --clear",
});
```

`UsageError` の `hint` を省略すると ``Run `app help` for usage.`` が出ます。

## エラー出力の形

```console
✗ missing required argument '<name>'
Run `greet help` for usage.
```

`onError` フックを定義すると、この報告と終了コードを丸ごと差し替えられます。`undefined` を返すと既定の処理に戻ります。

```ts
const cli = defineCli({
  name: "app",
  hooks: {
    onError: (error, io) => {
      if (error instanceof UsageError) return undefined; // 既定表示
      io.stderr(`internal error: ${String(error)}\n`);
      return 70;
    },
  },
});
```

## `IO`

`run` に渡る `IO` は外部との唯一の接点です。

```ts
interface IO {
  stdout(text: string): void;
  stderr(text: string): void;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly isTTY: boolean;
  readonly color: boolean;
  readonly columns?: number;
}
```

`createIO(overrides?)` で一部だけ差し替えた `IO` を作れます。既定値は `process` の stdout / stderr / env / 端末幅と、TTY 判定による色の自動検出です。

```ts
import { createIO } from "@buicl/full";

const io = createIO({ color: true });
```

`cli.run(argv, { io })` に渡せば、出力先をテストやパイプに差し替えられます。

## メッセージの i18n

ツールキットが出すユーザー向けの文字列はすべてメッセージカタログ由来です。`messages` に部分カタログを渡すと、英語の既定値にマージされます。

```ts
import { defineCli, jaMessages } from "@buicl/full";

const cli = defineCli({
  name: "app",
  messages: jaMessages, // 1 項目だけなら { commands: "サブコマンド" }
  commands: { /* ... */ },
});
```

カタログ（`Messages`）はヘルプの見出し、暗黙の `help` の説明、ヒント、未知のオプション/コマンド、値の不足、不正値、環境変数エラー、非推奨警告を網羅します。`defaultMessages` が英語、`jaMessages` が日本語のカタログです。

定義時バリデーションのエラー（short の重複、不正な default など）は開発者向けなので英語のままです。
