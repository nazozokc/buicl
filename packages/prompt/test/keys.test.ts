import { describe, expect, it } from "vitest";
import { isInteractive, keypresses } from "../src/keys.ts";
import type { Key } from "../src/keys.ts";
import { interactiveIO, promptIO, ttyIO } from "./io.ts";

/** Feed chunks through `keypresses` and collect every key until the input ends. */
const collect = async (chunks: readonly (string | Buffer)[]): Promise<Key[]> => {
  const { input, output } = ttyIO();
  const keys: Key[] = [];
  const done = (async () => {
    for await (const key of keypresses({ input, output })) keys.push(key);
  })();
  for (const chunk of chunks) input.write(chunk);
  input.end();
  await done;
  return keys;
};

describe("isInteractive", () => {
  it("requires both streams to be TTYs", () => {
    const plain = promptIO();
    expect(isInteractive({ input: plain.input, output: plain.output })).toBe(false);
    const tty = interactiveIO();
    expect(isInteractive({ input: tty.input, output: tty.output })).toBe(true);
  });
});

describe("keypresses", () => {
  it("decodes CSI arrow, home and end keys", async () => {
    expect(await collect(["\u001b[A\u001b[B\u001b[C\u001b[D"])).toEqual([
      { type: "up" },
      { type: "down" },
      { type: "right" },
      { type: "left" },
    ]);
    expect(await collect(["\u001b[H\u001b[F"])).toEqual([{ type: "home" }, { type: "end" }]);
    expect(await collect(["\u001b[1~\u001b[4~\u001b[7~\u001b[8~"])).toEqual([
      { type: "home" },
      { type: "end" },
      { type: "home" },
      { type: "end" },
    ]);
  });

  it("decodes delete, page keys and SS3 sequences", async () => {
    expect(await collect(["\u001b[3~\u001b[5~\u001b[6~"])).toEqual([
      { type: "delete" },
      { type: "pageup" },
      { type: "pagedown" },
    ]);
    expect(await collect(["\u001bOA\u001bOH\u001bOF"])).toEqual([
      { type: "up" },
      { type: "home" },
      { type: "end" },
    ]);
  });

  it("ignores unknown CSI sequences instead of leaking their parameters as text", async () => {
    expect(await collect(["\u001b[2~x"])).toEqual([{ type: "char", value: "x" }]);
    // Ctrl-Up carries parameters but still maps to the plain arrow.
    expect(await collect(["\u001b[1;5A"])).toEqual([{ type: "up" }]);
  });

  it("maps control characters", async () => {
    expect(await collect(["\u0001\u0004\u0005\u000b\u0015\u0017"])).toEqual([
      { type: "control", key: "a" },
      { type: "control", key: "d" },
      { type: "control", key: "e" },
      { type: "control", key: "k" },
      { type: "control", key: "u" },
      { type: "control", key: "w" },
    ]);
    expect(await collect(["\u0003"])).toEqual([{ type: "cancel" }]);
  });

  it("maps enter, newline, tab, space and backspace variants", async () => {
    expect(await collect(["\r\n\t \u007f\b"])).toEqual([
      { type: "enter" },
      { type: "newline" },
      { type: "tab" },
      { type: "space" },
      { type: "backspace" },
      { type: "backspace" },
    ]);
  });

  it("drops the ESC prefix of an Alt key", async () => {
    expect(await collect(["\u001ba"])).toEqual([{ type: "char", value: "a" }]);
  });

  it("reassembles an escape sequence split across chunks", async () => {
    expect(await collect(["\u001b", "[A"])).toEqual([{ type: "up" }]);
  });

  it("reassembles a UTF-8 character split across chunks", async () => {
    const bytes = Buffer.from("あ");
    expect(await collect([bytes.subarray(0, 2), bytes.subarray(2)])).toEqual([
      { type: "char", value: "あ" },
    ]);
  });

  it("reads a lone trailing ESC as Escape once the input ends", async () => {
    expect(await collect(["\u001b"])).toEqual([{ type: "escape" }]);
  });

  it("reads a pasted run as individual keys", async () => {
    expect(await collect(["ab"])).toEqual([
      { type: "char", value: "a" },
      { type: "char", value: "b" },
    ]);
  });
});
