# 描画

`@buicl/full/render` は core の幅計算を使った小さな端末レンダラを提供します。`logger` と `spinner` を除いて純関数で、その 2 つも `IO` に書くだけです。`process` には触れません。

```ts
import { columns, logger, spinner, table } from "@buicl/full/render";
```

## `table(options)`

```ts
const text = table({
  head: ["名前", "値"],
  rows: [
    ["あ", "1"],
    ["abc", "22"],
  ],
  align: ["left", "right"],
  gap: 2, // 既定
});
```

列幅は端末セル（East Asian Width や結合文字込み）で測るので、日本語や絵文字も揃います。painter を渡すとヘッダーが太字になり、最終セルに余計な空白は付きません。

## `columns(items, options?)`

```ts
columns(["build", "test", "lint", "release"], { width: 80, gap: 2 });
```

指定幅（既定 80）に収まるだけの列に短い項目を並べます。

## `logger(io, options?)`

```ts
const log = logger(io, { level: "info" });
log.debug("parsing"); // stdout、debug のときだけ
log.info("done");     // stdout
log.warn("slow");     // stderr
log.error("failed");  // stderr
```

レベルは `debug` / `info` / `warn` / `error` / `silent` で、下限未満は捨てられます。

## `spinner(io, options?)`

```ts
const spin = spinner(io, { interval: 80 });
spin.start("fetching");
spin.update("still fetching");
spin.stop("fetched");
```

非 TTY ではアニメーションしません。`start` / `update` は何も出さず、`stop` が最終テキストを出すので、パイプやログが汚れません。フレームと間隔は設定できます。

## `createPainter(enabled)`

ツールキット共通の ANSI パレット（`bold`、`dim`、`red`、`green`、`yellow`、`cyan`）。`enabled: false` ならすべて恒等関数になり、同じコードが端末にもパイプにも使えます。

```ts
const paint = createPainter(io.color);
io.stdout(paint.green("ok") + "\n");
```
