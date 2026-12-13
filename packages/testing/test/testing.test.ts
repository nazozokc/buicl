import { arg, command, defineCli } from "@buicl/core";
import { describe, expect, it } from "vitest";
import { helpSnapshot, runCommand } from "../src/index.ts";

const cli = defineCli({
  name: "demo",
  version: "1.0.0",
  commands: {
    hello: command({
      args: { name: arg.positional() },
      run: ({ values, io }) => {
        io.stdout(`hello ${values.name}\n`);
      },
    }),
  },
});

describe("runCommand", () => {
  it("captures stdout and the exit code", async () => {
    const result = await runCommand(cli, ["hello", "Ada"]);
    expect(result.code).toBe(0);
    expect(result.stdout).toBe("hello Ada\n");
    expect(result.stderr).toBe("");
  });

  it("captures usage errors", async () => {
    const result = await runCommand(cli, ["hello"]);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("missing required argument '<name>'");
  });

  it("forwards IO overrides", async () => {
    const result = await runCommand(cli, ["hello", "Ada"], { io: { color: true } });
    expect(result.code).toBe(0);
  });
});

describe("helpSnapshot", () => {
  it("renders a path without colour by default", () => {
    const help = helpSnapshot(cli, ["hello"]);
    expect(help).toContain("USAGE:");
    expect(help).toContain("<name>");
    expect(help).not.toContain("\u001b[");
  });
});
