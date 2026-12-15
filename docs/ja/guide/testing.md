# テスト

`run()` は `IO` を受け取れば `process` に触れません。`@buicl/full/testing` の `captureIO()` を渡すだけで、モックなしに統合テストが書けます。

```ts
import { captureIO } from "@buicl/full/testing";

const capture = captureIO();
const code = await cli.run(["hello", "world"], { io: capture.io });

expect(code).toBe(0);
expect(capture.stdout()).toBe("hello world\n");
```

## `captureIO(overrides?)`

```ts
interface CapturedIO {
  io: IO;
  stdout(): string; // これまでに stdout へ書かれた内容
  stderr(): string;
  reset(): void;    // 記録を消す。IO オブジェクトは同じ
}
```

既定では `env` が空、色は無効、TTY でもない扱いなので、アサーションが実行環境に依存しません。必要なフィールドだけ `overrides` で差し替えられます。

```ts
const capture = captureIO({ color: true, env: { NO_COLOR: "1" } });
```

## エラーケース

終了コードをそのまま検証できます。

```ts
import { UsageError } from "@buicl/full";

const capture = captureIO();
const code = await cli.run(["cache"], { io: capture.io });

expect(code).toBe(2);
expect(capture.stderr()).toContain("--clear");
```

## ヘルプもテストできる

`cli.help()` は純関数なので、スナップショットを取るだけです。

```ts
expect(cli.help()).toMatchSnapshot();
expect(cli.manpage()).toMatchSnapshot();
```

## 3 行を 1 回に

`@buicl/full/testing` は `runCommand` と `helpSnapshot` も公開しています。

```ts
import { helpSnapshot, runCommand } from "@buicl/full/testing";

const result = await runCommand(cli, ["cache", "--clear"]);
// result.code, result.stdout, result.stderr, result.io

expect(result.code).toBe(0);
expect(result.stdout).toContain("cleared");

expect(helpSnapshot(cli, ["cache"])).toContain("--clear");
```

`runCommand(cli, argv?, { io?, env? })` は `captureIO` と `cli.run` をまとめたもの（`env` は `io.env` のショートハンド）、`helpSnapshot(cli, path?, color?)` は色を既定で切った `cli.help()` です。

`promptStreams(input?)` は prompt 関数をテストで動かすための `{ input, output, written() }` を作ります。input は開いたままなので、EOF も見せたいときは `input.end()` を呼びます。
