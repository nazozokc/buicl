import { stripAnsi } from "@buicl/core";
import { captureIO } from "@buicl/testing";
import { describe, expect, it } from "vitest";
import { columns, createPainter, logger, spinner, table } from "../src/index.ts";

describe("table", () => {
  it("aligns columns by display width", () => {
    const output = table({
      head: ["名前", "値"],
      rows: [
        ["あ", "1"],
        ["abc", "22"],
      ],
    });
    expect(output.split("\n")).toEqual(["名前  値", "あ    1", "abc   22"]);
  });

  it("supports right alignment", () => {
    const output = table({ rows: [["a", "b"], ["ccc", "dd"]], align: ["right", "left"] });
    expect(output.split("\n")).toEqual(["  a  b", "ccc  dd"]);
  });

  it("returns an empty string for no rows", () => {
    expect(table({ rows: [] })).toBe("");
  });

  it("leaves no trailing spaces on a styled header", () => {
    const output = table({
      head: ["a", "b"],
      rows: [["1", "long"]],
      painter: createPainter(true),
    });
    for (const line of output.split("\n")) {
      expect(stripAnsi(line)).not.toMatch(/\s$/u);
    }
  });
});

describe("columns", () => {
  it("lays items out in rows that fit the width", () => {
    const output = columns(["a", "bb", "ccc", "dddd"], { width: 10, gap: 1 });
    const lines = output.split("\n");
    expect(lines.length).toBe(2);
    expect(output).toContain("a");
    expect(output).toContain("dddd");
  });

  it("returns an empty string for no items", () => {
    expect(columns([])).toBe("");
  });
});

describe("logger", () => {
  it("filters by level and routes warnings to stderr", () => {
    const capture = captureIO();
    const log = logger(capture.io, { level: "warn" });
    log.debug("d");
    log.info("i");
    log.warn("w");
    log.error("e");
    expect(capture.stdout()).toBe("");
    expect(capture.stderr()).toBe("warning: w\nerror: e\n");
  });

  it("prints nothing at the silent level", () => {
    const capture = captureIO();
    const log = logger(capture.io, { level: "silent" });
    log.error("e");
    expect(capture.stderr()).toBe("");
  });
});

describe("spinner", () => {
  it("stays quiet on a non-TTY and prints the final text", () => {
    const capture = captureIO();
    const spin = spinner(capture.io);
    spin.start("working");
    spin.update("still working");
    expect(capture.stdout()).toBe("");
    spin.stop("done");
    expect(capture.stdout()).toBe("done\n");
  });
});
