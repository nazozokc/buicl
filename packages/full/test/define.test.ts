import { command } from "@buicl/core";
import type { Plugin } from "@buicl/core";
import { captureIO } from "@buicl/testing";
import { describe, expect, it } from "vitest";
import { defineCli } from "../src/define.ts";

const cli = defineCli({
  name: "demo",
  version: "1.0.0",
  commands: { hello: command({ run: () => {} }) },
});

describe("built-in commands", () => {
  it("prints a completion script without listing itself in help", async () => {
    const capture = captureIO();
    expect(await cli.run(["completion", "bash"], { io: capture.io })).toBe(0);
    expect(capture.stdout()).toContain("complete -F");
    expect(cli.help()).not.toContain("completion");
  });

  it("prints the manpage", async () => {
    const capture = captureIO();
    expect(await cli.run(["manpage"], { io: capture.io })).toBe(0);
    expect(capture.stdout()).toContain("demo");
  });

  it("lets a user command with the same name win", async () => {
    const custom = defineCli({
      name: "demo",
      commands: {
        completion: command({
          run: ({ io }) => {
            io.stdout("mine\n");
          },
        }),
      },
    });
    const capture = captureIO();
    expect(await custom.run(["completion"], { io: capture.io })).toBe(0);
    expect(capture.stdout()).toBe("mine\n");
  });
});

describe("plugin settings", () => {
  it("forwards them to the plugin setup", () => {
    let seen: unknown;
    const plugin: Plugin = {
      name: "theme",
      setup: ({ settings }) => {
        seen = settings;
      },
    };

    defineCli(
      { name: "demo", plugins: [plugin] },
      { pluginSettings: { theme: { color: "red" } } },
    );
    expect(seen).toEqual({ color: "red" });
  });
});
