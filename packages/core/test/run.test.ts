import { describe, expect, it } from "vitest";
import { arg } from "../src/arg.ts";
import { defineCli } from "../src/cli.ts";
import { command } from "../src/command.ts";
import { UsageError } from "../src/errors.ts";
import { captureIO } from "../src/testing.ts";
import type { CompletionContext, RunContext } from "../src/types.ts";
import { displayWidth } from "../src/width.ts";

const seen: RunContext[] = [];
const hookOrder: string[] = [];

const cli = defineCli({
  name: "demo",
  version: "1.2.3",
  description: "demo cli",
  hooks: {
    beforeRun: () => {
      hookOrder.push("before");
    },
    afterRun: () => {
      hookOrder.push("after");
    },
  },
  commands: {
    hello: command({
      args: { name: arg.positional(), loud: arg.boolean({ short: "l" }) },
      run: (ctx) => {
        seen.push(ctx as RunContext);
        ctx.io.stdout(`hello ${ctx.values.name}${ctx.values.loud === true ? "!" : ""}\n`);
      },
    }),
    fail: command({ run: () => 3 }),
    boom: command({
      run: () => {
        throw new Error("kaboom");
      },
    }),
    usage: command({
      run: () => {
        throw new UsageError("bad flag combo", { hint: "Try `demo usage --safe`." });
      },
    }),
    args: command({
      run: (ctx) => {
        ctx.io.stdout(`${JSON.stringify({ positionals: ctx.positionals, rest: ctx.rest })}\n`);
      },
    }),
    pass: command({
      passthrough: true,
      run: (ctx) => {
        ctx.io.stdout(`${JSON.stringify({ passthrough: ctx.passthrough, rest: ctx.rest })}\n`);
      },
    }),
    nested: command({
      commands: {
        deep: command({ run: (ctx) => ctx.io.stdout(`${ctx.path.join("/")}\n`) }),
      },
    }),
  },
});

const run = async (argv: readonly string[]) => {
  seen.length = 0;
  hookOrder.length = 0;
  const capture = captureIO();
  const code = await cli.run(argv, { io: capture.io });
  return { code, stdout: capture.stdout(), stderr: capture.stderr() };
};

describe("run", () => {
  it("runs the command and exits 0", async () => {
    const result = await run(["hello", "world"]);
    expect(result.code).toBe(0);
    expect(result.stdout).toBe("hello world\n");
  });

  it("passes parsed values", async () => {
    await run(["hello", "world", "-l"]);
    expect(seen[0]?.values).toEqual({ name: "world", loud: true });
  });

  it("passes the command path", async () => {
    const result = await run(["nested", "deep"]);
    expect(result.stdout).toBe("nested/deep\n");
  });

  it("keeps extra positionals and rest", async () => {
    const result = await run(["args", "a", "--", "b", "c"]);
    expect(JSON.parse(result.stdout)).toEqual({ positionals: ["a"], rest: ["b", "c"] });
  });

  it("exposes passthrough tokens separately from rest", async () => {
    const result = await run(["pass", "--x", "a", "--", "b"]);
    expect(JSON.parse(result.stdout)).toEqual({ passthrough: ["--x"], rest: ["b"] });
  });

  it("uses the number a command returns", async () => {
    expect((await run(["fail"])).code).toBe(3);
  });
});

describe("builtins", () => {
  it("prints the version", async () => {
    const result = await run(["--version"]);
    expect(result.code).toBe(0);
    expect(result.stdout).toBe("1.2.3\n");
  });

  it("prints help for --help", async () => {
    const result = await run(["--help"]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("USAGE:");
  });

  it("wraps help to the IO's terminal width", async () => {
    const capture = captureIO({ columns: 30 });
    const code = await cli.run(["--help"], { io: capture.io });
    expect(code).toBe(0);
    for (const line of capture.stdout().split("\n")) {
      expect(displayWidth(line)).toBeLessThanOrEqual(30);
    }
  });

  it("prints help when both --help and --version are given", async () => {
    const result = await run(["--help", "--version"]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("USAGE:");
  });

  it("prints help even when the rest of the invocation is malformed", async () => {
    const result = await run(["--help", "bogus"]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("USAGE:");
    expect(result.stderr).toBe("");
  });

  it("prints help even when required arguments are missing", async () => {
    const result = await run(["hello", "--help"]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("demo hello");
    expect(result.stderr).toBe("");
  });

  it("prints help for `help <command>`", async () => {
    const result = await run(["help", "hello"]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("demo hello");
  });

  it("prints help for a nested `help` subcommand", async () => {
    const group = await run(["nested", "help"]);
    expect(group.code).toBe(0);
    expect(group.stdout).toContain("demo nested");

    const leaf = await run(["nested", "help", "deep"]);
    expect(leaf.code).toBe(0);
    expect(leaf.stdout).toContain("demo nested deep");
  });

  it("puts the root help on stderr when no command is given", async () => {
    const result = await run([]);
    expect(result.code).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("USAGE:");
  });

  it("puts group help on stderr when the group is invoked alone", async () => {
    const result = await run(["nested"]);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("demo nested <command>");
  });
});

describe("__complete", () => {
  it("prints the provider's candidates", async () => {
    const cli = defineCli({
      name: "d",
      complete: () => ["alpha", "beta"],
      commands: { hello: command({ run: () => {} }) },
    });
    const capture = captureIO();
    const code = await cli.run(["__complete", "hello", "--m"], { io: capture.io });
    expect(code).toBe(0);
    expect(capture.stdout()).toBe("alpha\nbeta\n");
    expect(capture.stderr()).toBe("");
  });

  it("passes words, current and the resolved path", async () => {
    let seen: CompletionContext | undefined;
    const cli = defineCli({
      name: "d",
      complete: (context) => {
        seen = context;
        return [];
      },
      commands: { hello: command({ run: () => {} }) },
    });
    await cli.run(["__complete", "hello", "wor"], { io: captureIO().io });
    expect(seen).toEqual({ words: ["hello", "wor"], current: "wor", path: ["hello"] });
  });

  it("does not descend into a command name that is an option value", async () => {
    let seenPath: readonly string[] | undefined;
    const cli = defineCli({
      name: "d",
      globals: { env: arg.string({ short: "e" }) },
      complete: (context) => {
        seenPath = context.path;
        return [];
      },
      commands: {
        prod: command({ run: () => {} }),
        build: command({ run: () => {} }),
      },
    });
    await cli.run(["__complete", "--env", "prod", ""], { io: captureIO().io });
    expect(seenPath).toEqual([]);

    await cli.run(["__complete", "-e", "prod", ""], { io: captureIO().io });
    expect(seenPath).toEqual([]);
  });

  it("swallows provider errors", async () => {
    const cli = defineCli({
      name: "d",
      complete: () => {
        throw new Error("boom");
      },
      commands: { a: command({ run: () => {} }) },
    });
    const capture = captureIO();
    expect(await cli.run(["__complete", "a"], { io: capture.io })).toBe(0);
    expect(capture.stdout()).toBe("");
    expect(capture.stderr()).toBe("");
  });

  it("prints nothing without a provider", async () => {
    const capture = captureIO();
    expect(await cli.run(["__complete", "a"], { io: capture.io })).toBe(0);
    expect(capture.stdout()).toBe("");
  });
});

describe("errors", () => {
  it("exits 2 for a usage error and hints at help", async () => {
    const result = await run(["hello"]);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("missing required argument");
    expect(result.stderr).toContain("Run `demo help` for usage.");
  });

  it("prints a custom hint", async () => {
    const result = await run(["usage"]);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("Try `demo usage --safe`.");
  });

  it("exits 2 for an unknown command with a suggestion", async () => {
    const result = await run(["helo", "world"]);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("did you mean 'hello'");
  });

  it("flattens control characters in messages and hints", async () => {
    const nasty = defineCli({
      name: "demo",
      commands: {
        bad: command({
          run: () => {
            throw new UsageError("bad\r\u009bEVIL\nforged", {
              hint: "hint\u009d\rEVIL\nforged",
            });
          },
        }),
      },
    });

    const capture = captureIO();
    const code = await nasty.run(["bad"], { io: capture.io });
    expect(code).toBe(2);
    expect(capture.stderr()).not.toContain("\r");
    expect(capture.stderr().trim().split("\n")).toHaveLength(2);
    expect(capture.stderr()).toContain("bad EVIL forged");
    expect(capture.stderr()).toContain("hint EVIL forged");
    expect(capture.stderr()).not.toContain("\u009b");
    expect(capture.stderr()).not.toContain("\u009d");
  });

  it("exits 1 for a runtime error without a hint", async () => {
    const result = await run(["boom"]);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("✗ kaboom");
    expect(result.stderr).not.toContain("for usage");
  });
});

describe("hooks", () => {
  it("wraps the run function", async () => {
    await run(["hello", "world"]);
    expect(hookOrder).toEqual(["before", "after"]);
  });

  it("skips them when parsing fails", async () => {
    await run(["hello"]);
    expect(hookOrder).toEqual([]);
  });

  it("still runs afterRun when the command throws", async () => {
    const result = await run(["boom"]);
    expect(result.code).toBe(1);
    expect(hookOrder).toEqual(["before", "after"]);
  });
});

describe("onError", () => {
  it("can replace the report and the exit code", async () => {
    const custom = defineCli({
      name: "x",
      hooks: {
        onError: (_error, io) => {
          io.stderr("custom\n");
          return 7;
        },
      },
      commands: { boom: command({ run: () => Promise.reject(new Error("nope")) }) },
    });

    const capture = captureIO();
    const code = await custom.run(["boom"], { io: capture.io });
    expect(code).toBe(7);
    expect(capture.stderr()).toBe("custom\n");
  });
});

describe("io", () => {
  it("does not colour when the IO says so", async () => {
    const capture = captureIO({ color: false });
    await cli.run(["hello"], { io: capture.io });
    expect(capture.stderr()).not.toContain("\u001b[");
  });

  it("colours the error marker when asked", async () => {
    const capture = captureIO({ color: true });
    await cli.run(["boom"], { io: capture.io });
    expect(capture.stderr()).toContain("\u001b[");
  });
});

describe("versionless CLI", () => {
  const versionless = defineCli({
    name: "nv",
    commands: { hello: command({ run: () => {} }) },
  });

  it("does not advertise --version in help", () => {
    expect(versionless.help()).not.toContain("--version");
  });

  it("rejects --version instead of printing 'unknown'", async () => {
    const capture = captureIO();
    const code = await versionless.run(["--version"], { io: capture.io });
    expect(code).toBe(2);
    expect(capture.stdout()).toBe("");
    expect(capture.stderr()).toContain("unknown option '--version'");
  });
});

describe("root run and default command", () => {
  const routed = defineCli({
    name: "route",
    defaultCommand: "serve",
    commands: {
      serve: command({
        args: { target: arg.positional({ required: false }) },
        run: ({ values, io }) => {
          io.stdout(`serve ${values.target ?? "default"}\n`);
        },
      }),
    },
  });

  it("dispatches a bare invocation to the default command", async () => {
    const capture = captureIO();
    expect(await routed.run([], { io: capture.io })).toBe(0);
    expect(capture.stdout()).toBe("serve default\n");
  });

  it("routes an unmatched first token into the default command", async () => {
    const capture = captureIO();
    expect(await routed.run(["web"], { io: capture.io })).toBe(0);
    expect(capture.stdout()).toBe("serve web\n");
  });

  it("routes options into the default command", async () => {
    const optioned = defineCli({
      name: "optioned",
      defaultCommand: "serve",
      commands: {
        serve: command({
          args: {
            port: arg.number({ short: "p", default: 3000 }),
            verbose: arg.boolean({ short: "v" }),
          },
          run: ({ values, io }) => {
            io.stdout(`serve ${values.port} ${values.verbose}\n`);
          },
        }),
      },
    });

    const long = captureIO();
    expect(await optioned.run(["--port", "8080", "--verbose"], { io: long.io })).toBe(0);
    expect(long.stdout()).toBe("serve 8080 true\n");

    const short = captureIO();
    expect(await optioned.run(["-vp", "9090"], { io: short.io })).toBe(0);
    expect(short.stdout()).toBe("serve 9090 true\n");
  });

  it("still shows the root help for --help", async () => {
    const capture = captureIO();
    expect(await routed.run(["--help"], { io: capture.io })).toBe(0);
    expect(capture.stdout()).toContain("COMMANDS:");
    expect(capture.stdout()).not.toContain("serve default");
  });

  const rooted = defineCli({
    name: "rooted",
    run: ({ io }) => {
      io.stdout("root\n");
    },
    commands: { sub: command({ run: () => {} }) },
  });

  it("runs the root run when no subcommand is named", async () => {
    const capture = captureIO();
    expect(await rooted.run([], { io: capture.io })).toBe(0);
    expect(capture.stdout()).toBe("root\n");
  });

  it("rejects run and defaultCommand together", () => {
    expect(() =>
      defineCli({
        name: "bad",
        run: () => {},
        defaultCommand: "sub",
        commands: { sub: command({ run: () => {} }) },
      }),
    ).toThrow(/cannot be combined/);
  });

  it("rejects an unknown defaultCommand", () => {
    expect(() => defineCli({ name: "bad", defaultCommand: "nope" })).toThrow(/does not exist/);
  });
});

describe("deprecation warnings", () => {
  const deprecated = defineCli({
    name: "dep",
    commands: {
      old: command({
        deprecated: "use new",
        args: { flag: arg.boolean({ deprecated: true }) },
        run: () => {},
      }),
    },
  });

  it("warns on stderr when a deprecated command or option is used", async () => {
    const capture = captureIO();
    expect(await deprecated.run(["old", "--flag"], { io: capture.io })).toBe(0);
    expect(capture.stderr()).toContain("command 'old' is deprecated: use new");
    expect(capture.stderr()).toContain("option '--flag' is deprecated");
  });

  it("does not warn for an unrelated command", async () => {
    const capture = captureIO();
    await deprecated.run(["help"], { io: capture.io });
    expect(capture.stderr()).toBe("");
  });
});
