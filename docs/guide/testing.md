# Testing

`run()` never touches `process` if you pass it an `IO`. Just pass `captureIO()` from `@buicl/full/testing` and you can write integration tests without mocks.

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

By default `env` is empty, color is disabled, and the output is treated as non-TTY, so assertions don't depend on the environment they run in. You can override only the fields you need through `overrides`.

```ts
const capture = captureIO({ color: true, env: { NO_COLOR: "1" } });
```

## Error cases

You can assert on exit codes directly.

```ts
import { UsageError } from "@buicl/full";

const capture = captureIO();
const code = await cli.run(["cache"], { io: capture.io });

expect(code).toBe(2);
expect(capture.stderr()).toContain("--clear");
```

## Help output is testable too

`cli.help()` is a pure function, so all you need is a snapshot.

```ts
expect(cli.help()).toMatchSnapshot();
expect(cli.manpage()).toMatchSnapshot();
```

## One call instead of three

`@buicl/full/testing` also exports `runCommand` and `helpSnapshot`.

```ts
import { helpSnapshot, runCommand } from "@buicl/full/testing";

const result = await runCommand(cli, ["cache", "--clear"]);
// result.code, result.stdout, result.stderr, result.io

expect(result.code).toBe(0);
expect(result.stdout).toContain("cleared");

expect(helpSnapshot(cli, ["cache"])).toContain("--clear");
```

`runCommand(cli, argv?, { io?, env? })` wraps `captureIO` and `cli.run` (`env` is shorthand for `io.env`); `helpSnapshot(cli, path?, color?)` returns `cli.help()` with colour off by default.

`promptStreams(input?)` builds `{ input, output, written() }` for driving the prompt functions in tests. The input stays open, so call `input.end()` when the prompt should also see end of input.
