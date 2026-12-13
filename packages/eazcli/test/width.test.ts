import { describe, expect, it } from "vitest";
import { displayWidth, padEnd, stripAnsi } from "../src/width.ts";

describe("displayWidth", () => {
  it("counts ASCII per character", () => {
    expect(displayWidth("hello")).toBe(5);
  });

  it("counts Japanese as two cells", () => {
    expect(displayWidth("東京")).toBe(4);
  });

  it("counts a fullwidth form as two cells", () => {
    expect(displayWidth("Ａ")).toBe(2);
  });

  it("counts an emoji as two cells", () => {
    expect(displayWidth("🌧")).toBe(2);
  });

  it("ignores combining marks", () => {
    expect(displayWidth("e\u0301")).toBe(1);
  });

  it("ignores escape sequences", () => {
    expect(displayWidth("\u001b[1mbold\u001b[0m")).toBe(4);
  });

  it("ignores zero-width joiners", () => {
    expect(displayWidth("\u200d")).toBe(0);
  });

  it("counts pictographs outside the main emoji blocks as two cells", () => {
    expect(displayWidth("✅")).toBe(2);
    expect(displayWidth("⚡")).toBe(2);
    expect(displayWidth("⌚")).toBe(2);
    expect(displayWidth("⭐")).toBe(2);
  });

  it("counts an emoji with a variation selector as two cells", () => {
    expect(displayWidth("❤️")).toBe(2);
    expect(displayWidth("1️⃣")).toBe(2);
  });

  it("counts a joined or flagged emoji as one two-cell glyph", () => {
    expect(displayWidth("👨‍👩‍👧‍👦")).toBe(2);
    expect(displayWidth("🇯🇵")).toBe(2);
    expect(displayWidth("🏳️‍🌈")).toBe(2);
  });
});

describe("stripAnsi", () => {
  it("removes SGR sequences", () => {
    expect(stripAnsi("\u001b[31mred\u001b[0m")).toBe("red");
  });
});

describe("padEnd", () => {
  it("pads by cells, not code units", () => {
    expect(padEnd("東京", 6)).toBe("東京  ");
  });

  it("does not truncate", () => {
    expect(padEnd("東京", 1)).toBe("東京");
  });
});
