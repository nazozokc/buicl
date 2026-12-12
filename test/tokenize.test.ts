import { describe, expect, it } from "vitest";
import { tokenize } from "../src/parse/tokenize.ts";

describe("tokenize", () => {
  it("splits positionals", () => {
    expect(tokenize(["a", "b"])).toEqual([
      { kind: "positional", raw: "a" },
      { kind: "positional", raw: "b" },
    ]);
  });

  it("reads a long option", () => {
    expect(tokenize(["--out"])).toEqual([{ kind: "long", raw: "--out", name: "out" }]);
  });

  it("reads a long option with a value", () => {
    expect(tokenize(["--out=dist"])).toEqual([
      { kind: "long", raw: "--out=dist", name: "out", value: "dist" },
    ]);
  });

  it("keeps an empty inline value", () => {
    expect(tokenize(["--out="])).toEqual([{ kind: "long", raw: "--out=", name: "out", value: "" }]);
  });

  it("reads a short option as a character bundle", () => {
    expect(tokenize(["-odist"])).toEqual([{ kind: "short", raw: "-odist", chars: "odist" }]);
  });

  it("reads a short option with an inline value", () => {
    expect(tokenize(["-o=dist"])).toEqual([
      { kind: "short", raw: "-o=dist", chars: "o", value: "dist" },
    ]);
  });

  it("keeps a lone dash as a positional", () => {
    expect(tokenize(["-"])).toEqual([{ kind: "positional", raw: "-" }]);
  });

  it("marks everything after -- literal", () => {
    expect(tokenize(["--", "--out", "x"])).toEqual([
      { kind: "terminator" },
      { kind: "positional", raw: "--out" },
      { kind: "positional", raw: "x" },
    ]);
  });

  it("treats an empty long name as positional", () => {
    expect(tokenize(["--=x"])).toEqual([{ kind: "positional", raw: "--=x" }]);
  });
});
