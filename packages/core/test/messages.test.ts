import { describe, expect, it } from "vitest";
import { arg } from "../src/arg.ts";
import { defineCli } from "../src/cli.ts";
import { command } from "../src/command.ts";
import { jaMessages } from "../src/messages.ts";
import { captureIO } from "../src/testing.ts";

const japanese = defineCli({
  name: "demo",
  version: "1.0.0",
  messages: jaMessages,
  commands: {
    hello: command({
      args: { name: arg.positional(), old: arg.boolean({ deprecated: "new を使ってください" }) },
      run: () => {},
    }),
  },
});

describe("message catalog", () => {
  it("translates help section titles", () => {
    const help = japanese.help();
    expect(help).toContain("使い方:");
    expect(help).toContain("コマンド:");
    expect(help).toContain("オプション:");
  });

  it("translates usage errors and the hint", async () => {
    const capture = captureIO();
    expect(await japanese.run(["hello"], { io: capture.io })).toBe(2);
    expect(capture.stderr()).toContain("必須の引数 '<name>' がありません");
    expect(capture.stderr()).toContain("`demo help` で使い方を表示します。");
  });

  it("translates unknown options", async () => {
    const capture = captureIO();
    expect(await japanese.run(["hello", "x", "--nope"], { io: capture.io })).toBe(2);
    expect(capture.stderr()).toContain("不明なオプション '--nope'");
  });

  it("translates deprecation warnings", async () => {
    const capture = captureIO();
    await japanese.run(["hello", "x", "--old"], { io: capture.io });
    expect(capture.stderr()).toContain("オプション '--old' は非推奨です: new を使ってください");
  });

  it("merges a partial catalog over English", () => {
    const partial = defineCli({
      name: "partial",
      messages: { commands: "SUBCOMMANDS" },
      commands: { go: command({ run: () => {} }) },
    });
    const help = partial.help();
    expect(help).toContain("SUBCOMMANDS:");
    expect(help).toContain("USAGE:");
  });
});
