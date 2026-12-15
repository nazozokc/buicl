import * as core from "@buicl/core";
import { captureIO } from "@buicl/testing";
import { describe, expect, it } from "vitest";
import * as mini from "../src/index.ts";

describe("@buicl/mini", () => {
  it("re-exports every runtime export of the core", () => {
    const missing = Object.keys(core).filter((name) => !(name in mini));
    expect(missing).toEqual([]);
  });

  it("runs a CLI declared through the mini entry", async () => {
    const cli = mini.defineCli({
      name: "mini",
      version: "1.0.0",
      commands: {
        greet: mini.command({
          args: {
            name: mini.arg.positional(),
            tags: mini.arg.string({ multiple: true }),
          },
          run: ({ values, io }) => {
            io.stdout(`hello ${values.name} ${(values.tags ?? []).join(",")}\n`);
          },
        }),
      },
    });
    const capture = captureIO();
    const code = await cli.run(["greet", "world", "--tags", "a", "--tags", "b"], {
      io: capture.io,
    });
    expect(code).toBe(0);
    expect(capture.stdout()).toBe("hello world a,b\n");
  });

  it("renders help and reports usage errors", async () => {
    const cli = mini.defineCli({
      name: "mini",
      commands: {
        greet: mini.command({
          args: { name: mini.arg.positional() },
          run: () => {},
        }),
      },
    });
    expect(cli.help()).toContain("USAGE:");
    expect(cli.help()).toContain("mini <command> [options]");

    const capture = captureIO();
    expect(await cli.run(["greet"], { io: capture.io })).toBe(2);
    expect(capture.stderr()).toContain("missing required argument '<name>'");
  });
});
