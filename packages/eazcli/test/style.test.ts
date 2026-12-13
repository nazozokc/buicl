import { describe, expect, it } from "vitest";
import { createPainter, detectColor } from "../src/style.ts";

describe("detectColor", () => {
  it("follows whether stdout is a terminal by default", () => {
    expect(detectColor({}, true)).toBe(true);
    expect(detectColor({}, false)).toBe(false);
  });

  it("lets FORCE_COLOR win over both NO_COLOR and a non-TTY", () => {
    expect(detectColor({ FORCE_COLOR: "1", NO_COLOR: "1" }, false)).toBe(true);
    expect(detectColor({ FORCE_COLOR: "true" }, false)).toBe(true);
  });

  it("treats FORCE_COLOR=0 as an explicit disable", () => {
    expect(detectColor({ FORCE_COLOR: "0" }, true)).toBe(false);
  });

  it("honours NO_COLOR and TERM=dumb", () => {
    expect(detectColor({ NO_COLOR: "1" }, true)).toBe(false);
    expect(detectColor({ TERM: "dumb" }, true)).toBe(false);
  });
});

describe("createPainter", () => {
  it("is the identity when disabled", () => {
    const painter = createPainter(false);
    expect(painter.bold("x")).toBe("x");
    expect(painter.enabled).toBe(false);
  });

  it("wraps text when enabled", () => {
    expect(createPainter(true).bold("x")).toBe("\u001b[1mx\u001b[0m");
  });
});
