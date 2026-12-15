import { createInterface } from "node:readline/promises";
import { arg, command, defineCli } from "@buicl/core";
import { describe, expect, it } from "vitest";
import { helpSnapshot, promptStreams, runCommand } from "../src/index.ts";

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

  it("forwards the env shorthand", async () => {
    const envCli = defineCli({
      name: "env-demo",
      commands: {
        show: command({
          args: { name: arg.string({ env: "NAME" }) },
          run: ({ values, io }) => io.stdout(`${values.name}\n`),
        }),
      },
    });
    const result = await runCommand(envCli, ["show"], { env: { NAME: "Ada" } });
    expect(result.stdout).toBe("Ada\n");
  });
});

describe("promptStreams", () => {
  it("feeds text to a prompt and collects its output", async () => {
    const streams = promptStreams("Ada\n");
    const rl = createInterface({
      input: streams.input,
      output: streams.output,
      terminal: false,
    });
    await expect(rl.question("Name: ")).resolves.toBe("Ada");
    rl.close();
    expect(streams.written()).toContain("Name: ");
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
