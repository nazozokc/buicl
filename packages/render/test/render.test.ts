import { displayWidth, stripAnsi } from "@buicl/core";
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

  it("centers a column", () => {
    const output = table({
      rows: [
        ["a", "x"],
        ["abc", "y"],
      ],
      align: ["center"],
    });
    expect(output.split("\n")).toEqual([" a   x", "abc  y"]);
  });

  it("wraps cells to the column limit", () => {
    const output = table({ rows: [["the quick brown fox", "z"]], maxWidth: [10, 5] });
    expect(output.split("\n")).toEqual(["the quick  z", "brown fox"]);
    for (const line of output.split("\n")) expect(displayWidth(line)).toBeLessThanOrEqual(12);
  });

  it("renders multi-line cells row by row", () => {
    expect(table({ rows: [["a\nbb", "x"]] }).split("\n")).toEqual(["a   x", "bb"]);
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

  it("fills columns top-to-bottom when asked", () => {
    const output = columns(["a", "b", "c", "d", "e"], {
      width: 7,
      gap: 1,
      direction: "column",
    });
    expect(output.split("\n")).toEqual(["a c e", "b d"]);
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

  it("prefixes scoped and timestamped lines", () => {
    const capture = captureIO();
    logger(capture.io, { scope: "db", timestamps: true }).info("ready");
    expect(capture.stdout()).toMatch(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z \[db\] ready\n$/u);
  });

  it("nests scopes with child", () => {
    const capture = captureIO();
    logger(capture.io, { scope: "db" }).child("query").warn("slow");
    expect(capture.stderr()).toBe("[db.query] warning: slow\n");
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

  it("marks success, failure and warning", () => {
    const capture = captureIO();
    const spin = spinner(capture.io);
    spin.start("work");
    spin.succeed("done");
    spin.fail("bad");
    spin.warn("careful");
    expect(capture.stdout()).toBe("✔ done\n✖ bad\n⚠ careful\n");
  });

  it("can append the elapsed time to the final line", () => {
    const capture = captureIO();
    const spin = spinner(capture.io, { elapsed: true });
    spin.start("work");
    spin.succeed("done");
    expect(capture.stdout()).toMatch(/^✔ done \(\d+\.\d+s\)\n$/u);
  });
});
