import { describe, expect, expectTypeOf, it } from "vitest";
import { arg } from "../src/arg.ts";
import { defineCli } from "../src/cli.ts";
import { command } from "../src/command.ts";
import { captureIO } from "../src/testing.ts";

/**
 * Runtime companion to `types.test.ts`: the `expectTypeOf` assertions are
 * checked by `tsc` during `pnpm typecheck` and are no-ops here, so each block
 * also executes the code it describes.
 */
describe("type inference at the declaration", () => {
  it("infers values from the declaration, including globals", async () => {
    const cli = defineCli({
      name: "typed",
      globals: { json: arg.boolean({ short: "j" }) },
      commands: (cmd) => ({
        hello: cmd({
          args: {
            name: arg.positional(),
            tags: arg.string({ multiple: true }),
            port: arg.number({ default: 8080 }),
            mode: arg.oneOf(["dev", "prod"]),
            rest: arg.positional({ multiple: true, required: false }),
          },
          run: ({ values }) => {
            expectTypeOf(values.name).toEqualTypeOf<string>();
            expectTypeOf(values.tags).toEqualTypeOf<string[] | undefined>();
            expectTypeOf(values.port).toEqualTypeOf<number>();
            expectTypeOf(values.mode).toEqualTypeOf<"dev" | "prod" | undefined>();
            expectTypeOf(values.rest).toEqualTypeOf<string[]>();
            expectTypeOf(values.json).toEqualTypeOf<boolean | undefined>();
          },
        }),
      }),
    });

    const capture = captureIO();
    expect(await cli.run(["hello", "world"], { io: capture.io })).toBe(0);
  });

  it("types the cli surface", () => {
    const cli = defineCli({ name: "typed", commands: { ping: command({ run: () => {} }) } });
    expectTypeOf(cli.help()).toEqualTypeOf<string>();
    expectTypeOf(cli.help(["ping"], { color: true, width: 40 })).toEqualTypeOf<string>();
    expectTypeOf(cli.run([])).toEqualTypeOf<Promise<number>>();
  });

  it("narrows literals and removes undefined with defaults", () => {
    const cli = defineCli({
      name: "typed",
      commands: {
        show: command({
          args: {
            mode: arg.oneOf(["fast", "safe"], { default: "fast" }),
            count: arg.count({ short: "v" }),
            force: arg.boolean({ default: false }),
          },
          run: ({ values }) => {
            expectTypeOf(values.mode).toEqualTypeOf<"fast" | "safe">();
            expectTypeOf(values.count).toEqualTypeOf<number>();
            expectTypeOf(values.force).toEqualTypeOf<boolean>();
          },
        }),
      },
    });
    expect(cli.help()).toContain("USAGE:");
  });
});
