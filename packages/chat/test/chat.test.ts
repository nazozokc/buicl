import { promptStreams } from "@buicl/testing";
import { describe, expect, it, vi } from "vitest";
import { chat } from "../src/chat.ts";
import type { ChatHandler } from "../src/types.ts";

const run = async (
  input: string,
  handler: ChatHandler,
  extra: Parameters<typeof chat>[0] extends infer O
    ? Partial<O>
    : never = {},
) => {
  const streams = promptStreams(input);
  const result = await chat({
    input: streams.input,
    output: streams.output,
    color: false,
    width: 80,
    handler,
    ...extra,
  });
  return { result, output: streams.written() };
};

describe("chat piped loop", () => {
  it("runs a turn, streams the reply and exits", async () => {
    const seen: string[] = [];
    const { result, output } = await run(
      "hello\n/exit\n",
      async (text, ctl) => {
        seen.push(text);
        ctl.delta(`echo:${text}`);
      },
    );
    expect(result.exitReason).toBe("exit");
    expect(seen).toEqual(["hello"]);
    expect(output).toContain("❯ hello");
    expect(output).toContain("echo:hello");
  });

  it("ends with eof when input closes", async () => {
    const streams = promptStreams("hi\n");
    streams.input.end();
    const result = await chat({
      input: streams.input,
      output: streams.output,
      color: false,
      width: 80,
      handler: (_text, ctl) => ctl.delta("ok"),
    });
    expect(result.exitReason).toBe("eof");
    expect(streams.written()).toContain("ok");
  });

  it("renders tool call cards", async () => {
    const { output } = await run("go\n/exit\n", (_text, ctl) => {
      const id = ctl.toolStart({ name: "search", args: { q: "x" } });
      ctl.toolEnd({ id, result: "3 hits" });
      ctl.delta("done");
    });
    expect(output).toContain("⚙ search");
    expect(output).toContain("3 hits");
    expect(output).toContain("done");
  });

  it("shows /help output", async () => {
    const { output, result } = await run("/help\n/exit\n", vi.fn());
    expect(result.exitReason).toBe("exit");
    expect(output).toContain("Commands:");
    expect(output).toContain("/help");
    expect(output).toContain("/clear");
  });

  it("reports unknown slash commands without leaving the loop", async () => {
    const { output, result } = await run("/nope\n/exit\n", vi.fn());
    expect(result.exitReason).toBe("exit");
    expect(output).toContain("Unknown command /nope");
  });

  it("prints an unknown slash notice only once before the next message", async () => {
    const { output } = await run("/nope\nhi\n/exit\n", (_text, ctl) => ctl.delta("reply"));
    expect(output.match(/Unknown command \/nope/g) ?? []).toHaveLength(1);
    expect(output).toContain("❯ hi");
    expect(output).toContain("reply");
  });

  it("clears the transcript on /clear", async () => {
    const { output } = await run("hi\n/clear\n/exit\n", (_t, ctl) => ctl.delta("reply"));
    // The separator is printed and the loop survives the clear.
    expect(output).toContain("─".repeat(10));
    expect(output).toContain("reply");
  });

  it("renders handler errors as a system notice", async () => {
    const { output } = await run("boom\n/exit\n", async () => {
      throw new Error("kaboom");
    });
    expect(output).toContain("Error: kaboom");
  });

  it("returns the submitted history", async () => {
    const { result } = await run("first\nsecond\n/exit\n", vi.fn());
    expect(result.history).toEqual(["first", "second"]);
  });

  it("joins backslash-continued lines into one message", async () => {
    const seen: string[] = [];
    const { result } = await run("line1\\\nline2\n/exit\n", (text) => {
      seen.push(text);
    });
    expect(result.exitReason).toBe("exit");
    expect(seen).toEqual(["line1\nline2"]);
  });
});
