import { describe, expect, it } from "vitest";
import { arg } from "../src/arg.ts";
import { defineCli } from "../src/cli.ts";
import { command, withGlobals } from "../src/command.ts";
import { captureIO } from "../src/testing.ts";

const globals = {
  json: arg.boolean({ description: "print raw JSON" }),
  config: arg.string({ short: "c", default: "default.json", description: "config file" }),
} as const;

const cmd = withGlobals(globals);

const cli = defineCli({
  name: "demo",
  version: "1.0.0",
  description: "demo cli",
  args: globals,
  commands: {
    hello: cmd({
      description: "say hello",
      args: { name: arg.positional(), loud: arg.boolean({ short: "l" }) },
      run: ({ values, io }) => {
        io.stdout(`${JSON.stringify(values)}\n`);
      },
    }),
    nested: cmd({
      description: "a group",
      commands: {
        deep: cmd({
          run: ({ values, io }) => {
            io.stdout(`${JSON.stringify(values)}\n`);
          },
        }),
      },
    }),
  },
});

const run = async (argv: readonly string[]) => {
  const capture = captureIO();
  const code = await cli.run(argv, { io: capture.io });
  return { code, stdout: capture.stdout(), stderr: capture.stderr() };
};

describe("global options", () => {
  it("parses globals together with a command's own arguments", async () => {
    const result = await run(["hello", "world", "--json"]);
    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      json: true,
      config: "default.json",
      name: "world",
    });
  });

  it("applies global defaults", async () => {
    const result = await run(["hello", "world"]);
    expect(JSON.parse(result.stdout)).toMatchObject({ config: "default.json" });
  });

  it("accepts globals before the command name", async () => {
    const result = await run(["--json", "hello", "world"]);
    expect(JSON.parse(result.stdout)).toMatchObject({ json: true, name: "world" });
  });

  it("routes the implicit help after a global option", async () => {
    const result = await run(["--json", "help", "hello"]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("demo hello");
  });

  it("accepts globals on nested commands", async () => {
    const result = await run(["nested", "deep", "-c", "custom.json"]);
    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({ config: "custom.json" });
  });

  it("supports negation and repeated globals", async () => {
    const richGlobals = {
      json: arg.boolean(),
      tag: arg.string({ multiple: true }),
      mode: arg.oneOf(["a", "b"], { default: "a" }),
    };
    const richCmd = withGlobals(richGlobals);
    const rich = defineCli({
      name: "rich",
      args: richGlobals,
      commands: {
        go: richCmd({
          run: ({ values, io }) => {
            io.stdout(`${JSON.stringify(values)}\n`);
          },
        }),
      },
    });

    const capture = captureIO();
    expect(
      await rich.run(["go", "--no-json", "--tag", "x", "--tag", "y", "--mode", "b"], {
        io: capture.io,
      }),
    ).toBe(0);
    expect(JSON.parse(capture.stdout())).toMatchObject({
      json: false,
      tag: ["x", "y"],
      mode: "b",
    });
  });

  it("validates global choices", async () => {
    const richGlobals = { mode: arg.oneOf(["a", "b"], { default: "a" }) };
    const richCmd = withGlobals(richGlobals);
    const rich = defineCli({
      name: "rich",
      args: richGlobals,
      commands: { go: richCmd({ run: () => {} }) },
    });

    const capture = captureIO();
    expect(await rich.run(["go", "--mode", "c"], { io: capture.io })).toBe(2);
    expect(capture.stderr()).toContain("must be one of a, b");
  });

  it("enforces required globals on every command", async () => {
    const requiredGlobals = { token: arg.string({ required: true }) };
    const requiredCmd = withGlobals(requiredGlobals);
    const required = defineCli({
      name: "required",
      args: requiredGlobals,
      commands: {
        go: requiredCmd({
          run: ({ values, io }) => {
            io.stdout(`${values.token}\n`);
          },
        }),
      },
    });

    const missing = captureIO();
    expect(await required.run(["go"], { io: missing.io })).toBe(2);
    expect(missing.stderr()).toContain("'--token' is required");

    const present = captureIO();
    expect(await required.run(["go", "--token", "t"], { io: present.io })).toBe(0);
    expect(present.stdout()).toBe("t\n");
  });
});

describe("global options in help and completion", () => {
  it("shows them in the root help", () => {
    const help = cli.help();
    expect(help).toContain("-c, --config");
    expect(help).toContain("--json");
  });

  it("shows them in a command's help", () => {
    const help = cli.help(["hello"]);
    expect(help).toContain("-c, --config");
    expect(help).toContain("--json");
  });

  it("generates them for every shell", () => {
    for (const shell of ["bash", "zsh", "fish"] as const) {
      const script = cli.completion(shell);
      expect(script).toContain("json");
      expect(script).toContain("config");
    }
  });
});

describe("definition-time validation", () => {
  it("rejects a positional global", () => {
    expect(() =>
      defineCli({
        name: "bad",
        args: { file: arg.positional() },
        commands: {},
      }),
    ).toThrow("global argument 'file' cannot be positional");
  });

  it("rejects a positional global as soon as it is bound", () => {
    expect(() => withGlobals({ file: arg.positional() })).toThrow(
      "global argument 'file' cannot be positional",
    );
  });

  it("rejects a duplicated key", () => {
    expect(() =>
      defineCli({
        name: "bad",
        args: { json: arg.boolean() },
        commands: { go: command({ args: { json: arg.boolean() }, run: () => {} }) },
      }),
    ).toThrow("'json' is declared as both a global option and a command option");
  });

  it("rejects a duplicated short option", () => {
    expect(() =>
      defineCli({
        name: "bad",
        args: { config: arg.string({ short: "c" }) },
        commands: { go: command({ args: { color: arg.string({ short: "c" }) }, run: () => {} }) },
      }),
    ).toThrow("short option '-c' is used by both a global option and a command option");
  });

  it("rejects a negation that collides with another long option", () => {
    expect(() =>
      defineCli({
        name: "bad",
        args: { foo: arg.boolean() },
        commands: { go: command({ args: { noFoo: arg.boolean() }, run: () => {} }) },
      }),
    ).toThrow("'foo' implies '--no-foo', which collides with a command option");
  });
});
