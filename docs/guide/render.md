# Rendering

`@buicl/full/render` provides small terminal renderers built on the core width helpers. Everything is pure except `logger` and `spinner`, which write through an `IO`. Nothing touches `process`.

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
  gap: 2, // default
});
```

Columns are measured in terminal cells (East Asian width and combining characters included), so Japanese text and emoji line up. The header is bold when a painter is given; the last cell is never padded with trailing spaces.

## `columns(items, options?)`

```ts
columns(["build", "test", "lint", "release"], { width: 80, gap: 2 });
```

Lays short items out in as many columns as fit the given width (default 80).

## `logger(io, options?)`

```ts
const log = logger(io, { level: "info" });
log.debug("parsing"); // stdout, only at debug
log.info("done");     // stdout
log.warn("slow");     // stderr
log.error("failed");  // stderr
```

Levels are `debug` / `info` / `warn` / `error` / `silent`; the minimum is filtered.

## `spinner(io, options?)`

```ts
const spin = spinner(io, { interval: 80 });
spin.start("fetching");
spin.update("still fetching");
spin.stop("fetched");
```

On a non-TTY nothing animates: `start` / `update` are silent and `stop` prints the final text, so pipes and logs stay clean. Frames and interval are configurable.

## `createPainter(enabled)`

The ANSI palette used across the toolkit (`bold`, `dim`, `red`, `green`, `yellow`, `cyan`). With `enabled: false` every function is the identity, so the same code serves terminals and pipes.

```ts
const paint = createPainter(io.color);
io.stdout(paint.green("ok") + "\n");
```
