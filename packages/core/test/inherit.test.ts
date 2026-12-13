import { describe, expect, it } from "vitest";
import { arg } from "../src/arg.ts";
import { command } from "../src/command.ts";
import { compileCli } from "../src/compile.ts";
import { renderHelp } from "../src/help.ts";
import { parseArgv } from "../src/parse/resolve.ts";
import { createPainter } from "../src/style.ts";

const cli = compileCli({
  name: "inh",
  commands: {
    remote: command({
      args: { verbose: arg.count({ short: "v" }), name: arg.string() },
      commands: (cmd) => ({
        add: cmd({
          args: { url: arg.positional() },
          run: () => {},
        }),
      }),
    }),
  },
});

describe("inherited arguments", () => {
  it("parses a parent option before the child", () => {
    const result = parseArgv(cli, ["remote", "-v", "add", "https://x"]);
    expect(result.path).toEqual(["remote", "add"]);
    expect(result.values.verbose).toBe(1);
    expect(result.values.url).toBe("https://x");
  });

  it("parses a parent option after the child", () => {
    const result = parseArgv(cli, ["remote", "add", "-vv", "https://x"]);
    expect(result.values.verbose).toBe(2);
  });

  it("lists inherited options in the child help", () => {
    const help = renderHelp(cli, ["remote", "add"], createPainter(false));
    expect(help).toContain("INHERITED OPTIONS:");
    expect(help).toContain("--verbose");
  });

  it("rejects a collision with the parent's option", () => {
    expect(() =>
      compileCli({
        name: "bad",
        commands: {
          group: command({
            args: { verbose: arg.boolean() },
            commands: (cmd) => ({
              child: cmd({ args: { verbose: arg.boolean() }, run: () => {} }),
            }),
          }),
        },
      }),
    ).toThrow(/declared as both an inherited option and a command option/);
  });
});
