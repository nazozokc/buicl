import { describe, expectTypeOf, it } from "vitest";
import { defineCli } from "../src/define.ts";

/** Compile-time checks for the `@buicl/full` surface; `tsc` enforces them. */
describe("FullCli types", () => {
  it("always exposes completion and manpage", () => {
    const cli = defineCli({ name: "typed" });
    expectTypeOf(cli.completion("bash")).toEqualTypeOf<string>();
    expectTypeOf(cli.manpage()).toEqualTypeOf<string>();
    expectTypeOf(cli.manpage({ section: 7, date: "2026-12-15" })).toEqualTypeOf<string>();
  });
});
