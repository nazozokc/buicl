import { displayWidth } from "@buicl/core";
import { describe, expect, it } from "vitest";
import {
  renderComposer,
  renderItem,
  renderTranscript,
  renderWelcome,
  tailLines,
  truncate,
} from "../src/render.ts";
import { createCommands } from "../src/commands.ts";
import type { ChatItem } from "../src/types.ts";

const user = (text: string): ChatItem => ({ id: 1, kind: "user", text });
const assistant = (text: string, status: "done" | "streaming" | "error" = "done"): ChatItem => ({
  id: 2,
  kind: "assistant",
  text,
  status,
});
const tool = (over: Partial<Extract<ChatItem, { kind: "tool" }>> = {}): ChatItem => ({
  id: 3,
  kind: "tool",
  callId: "t1",
  name: "read",
  status: "done",
  ...over,
});
const system = (text: string, tone: "info" | "error" = "info"): ChatItem => ({
  id: 4,
  kind: "system",
  text,
  tone,
});

describe("renderItem roles", () => {
  it("prefixes user messages with the glyph", () => {
    expect(renderItem(user("hi"))).toBe("❯ hi");
  });

  it("indents assistant markdown", () => {
    expect(renderItem(assistant("hello"))).toBe("  hello");
  });

  it("shows a cursor for an empty streaming assistant", () => {
    expect(renderItem(assistant("", "streaming"))).toBe("  ▏");
  });

  it("renders a running tool card with a spinner frame", () => {
    expect(renderItem(tool({ status: "running" }), { frame: 0 })).toBe(
      "  ⚙ read\n    ⠋ running",
    );
  });

  it("renders a finished tool result", () => {
    expect(renderItem(tool({ resultText: "ok" }))).toBe("  ⚙ read\n    ✔ ok");
  });

  it("renders a failed tool result", () => {
    const out = renderItem(tool({ status: "error", resultText: "boom" }));
    expect(out).toContain("✖");
    expect(out).toContain("boom");
  });

  it("renders system notices", () => {
    expect(renderItem(system("careful"))).toBe("  ⚠ careful");
  });
});

describe("renderTranscript", () => {
  it("separates items with a blank line", () => {
    expect(renderTranscript([user("a"), assistant("b")])).toBe("❯ a\n\n  b");
  });

  it("keeps every line within the requested width", () => {
    const items: ChatItem[] = [
      user("the quick brown fox jumps over the lazy dog"),
      assistant("# Heading\n\nSome **bold** and `code` and a long paragraph that wraps several times."),
      tool({ argsText: "a very long argument string that should be truncated", resultText: "line one\nline two\nline three" }),
      system("a notice that is also fairly long and should wrap within the width limit"),
    ];
    const out = renderTranscript(items, { width: 30 });
    for (const line of out.split("\n")) {
      if (line !== "") expect(displayWidth(line)).toBeLessThanOrEqual(30);
    }
  });

  it("caps long tool results", () => {
    const result = Array.from({ length: 20 }, (_, i) => `line${i}`).join("\n");
    const out = renderItem(tool({ resultText: result }), { width: 80 });
    expect(out).toContain("more lines");
  });
});

describe("renderComposer", () => {
  it("renders a cursor at the end of the buffer", () => {
    expect(renderComposer("abc", 3, { hint: false })).toBe("❯ abc▏");
  });

  it("renders an empty buffer", () => {
    expect(renderComposer("", 0, { hint: false })).toBe("❯ ▏");
  });

  it("renders multiple logical lines with continuation indent", () => {
    expect(renderComposer("a\nb", 3, { hint: false })).toBe("❯ a\n  b▏");
  });

  it("appends the hint by default", () => {
    expect(renderComposer("a", 1)).toContain("Enter send");
  });

  it("shows matching slash commands", () => {
    const commands = createCommands();
    const out = renderComposer("/he", 3, { matches: commands, hint: false });
    expect(out).toContain("/help");
  });

  it("wraps long input without exceeding width", () => {
    const out = renderComposer("word ".repeat(30), 149, { width: 40, hint: false });
    for (const line of out.split("\n")) {
      expect(displayWidth(line)).toBeLessThanOrEqual(40);
    }
  });
});

describe("helpers", () => {
  it("truncate adds an ellipsis only when needed", () => {
    expect(truncate("abc", 10)).toBe("abc");
    expect(truncate("abcdefghij", 5)).toBe("abcd…");
  });

  it("tailLines keeps the last n lines", () => {
    expect(tailLines("a\nb\nc\nd", 2)).toBe("c\nd");
    expect(tailLines("a\nb", 5)).toBe("a\nb");
  });

  it("renders welcome text indented", () => {
    expect(renderWelcome("hello")).toBe("  hello");
  });
});
