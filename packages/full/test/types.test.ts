import { describe, expectTypeOf, it } from "vitest";
import { defineCli } from "../src/define.ts";
import { definePlugin } from "../src/index.ts";
import type { Args, Plugin } from "../src/index.ts";

/** Compile-time checks for the `@buicl/full` surface; `tsc` enforces them. */
describe("FullCli types", () => {
  it("always exposes completion and manpage", () => {
    const cli = defineCli({ name: "typed" });
    expectTypeOf(cli.completion("bash")).toEqualTypeOf<string>();
    expectTypeOf(cli.manpage()).toEqualTypeOf<string>();
    expectTypeOf(cli.manpage({ section: 7, date: "2026-12-15" })).toEqualTypeOf<string>();
  });

  it("types plugin settings through definePlugin", () => {
    const plugin = definePlugin<Args, { color: string }>({
      name: "theme",
      setup: ({ settings }) => {
        expectTypeOf(settings).toEqualTypeOf<{ color: string }>();
      },
    });
    expectTypeOf(plugin).toMatchTypeOf<Plugin>();
  });
});
