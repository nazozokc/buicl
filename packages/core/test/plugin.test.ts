import { describe, expect, it } from "vitest";
import { arg } from "../src/arg.ts";
import { createCli, defineCli } from "../src/cli.ts";
import { command } from "../src/command.ts";
import { UsageError } from "../src/errors.ts";
import type { Plugin, PluginCliInfo } from "../src/plugin.ts";
import { definePlugin } from "../src/plugin.ts";
import { captureIO } from "../src/testing.ts";
import type { Args, Cli, RunOutcome } from "../src/types.ts";

const run = async (cli: Cli, argv: readonly string[]) => {
  const capture = captureIO();
  const code = await cli.run(argv, { io: capture.io });
  return { code, stdout: capture.stdout(), stderr: capture.stderr() };
};

const value = (values: unknown, key: string): unknown =>
  (values as Record<string, unknown>)[key];

describe("plugin contributions", () => {
  it("adds commands and global options", async () => {
    const plugin: Plugin = {
      name: "greet",
      setup: () => ({
        globals: { loud: arg.boolean({ short: "L" }) },
        commands: {
          greet: command({
            args: { name: arg.positional({ required: false }) },
            run: (ctx) => {
              const loud = value(ctx.values, "loud") === true;
              ctx.io.stdout(`hi ${ctx.values.name ?? "there"}${loud ? "!" : ""}\n`);
            },
          }),
        },
      }),
    };

    const cli = defineCli({ name: "demo", plugins: [plugin] });
    expect((await run(cli, ["greet", "nana", "-L"])).stdout).toBe("hi nana!\n");
  });

  it("lets the declaration win over a plugin command", async () => {
    const cli = defineCli({
      name: "demo",
      plugins: [
        {
          name: "p",
          setup: () => ({
            commands: { hello: command({ run: (ctx) => ctx.io.stdout("plugin\n") }) },
          }),
        },
      ],
      commands: { hello: command({ run: (ctx) => ctx.io.stdout("user\n") }) },
    });

    expect((await run(cli, ["hello"])).stdout).toBe("user\n");
  });

  it("merges messages and appends footer lines", () => {
    const cli = defineCli({
      name: "demo",
      plugins: [
        {
          name: "copy",
          setup: () => ({ messages: { usage: "使い方" }, footer: ["plugin footer"] }),
        },
      ],
      commands: { hello: command({ run: () => {} }) },
    });

    expect(cli.help()).toContain("使い方");
    expect(cli.help()).toContain("plugin footer");
  });

  it("hands each plugin its settings by name", () => {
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

  it("rejects duplicate plugin names", () => {
    expect(() =>
      defineCli({ name: "demo", plugins: [{ name: "p" }, { name: "p" }] }),
    ).toThrow(/declared more than once/);
  });

  it("rejects a global option declared twice", () => {
    expect(() =>
      defineCli({
        name: "demo",
        globals: { verbose: arg.boolean() },
        plugins: [{ name: "p", setup: () => ({ globals: { verbose: arg.boolean() } }) }],
      }),
    ).toThrow("buicl: plugin 'p': global option 'verbose' is already declared");
  });

  it("accepts a global whose name exists on Object.prototype", async () => {
    const cli = defineCli({
      name: "demo",
      plugins: [{ name: "p", setup: () => ({ globals: { toString: arg.boolean() } }) }],
      commands: {
        go: command({
          run: (ctx) =>
            ctx.io.stdout(`${String((ctx.values as Record<string, unknown>).toString)}\n`),
        }),
      },
    });

    expect((await run(cli, ["go", "--to-string"])).stdout).toBe("true\n");
  });

  it("names the plugin that failed in setup", () => {
    expect(() =>
      defineCli({
        name: "demo",
        plugins: [
          {
            name: "bad",
            setup: () => {
              throw new Error("nope");
            },
          },
        ],
      }),
    ).toThrow("buicl: plugin 'bad': nope");
  });

  it("validates the compiled tree after every plugin is applied", () => {
    let info: PluginCliInfo | undefined;
    const cli = defineCli({
      name: "demo",
      version: "1.0.0",
      plugins: [
        {
          name: "strict",
          setup: () => ({
            validate: (compiled) => {
              info = compiled;
              if (!compiled.commands.some((entry) => entry.path[0] === "serve")) {
                throw new Error("serve is required");
              }
            },
          }),
        },
      ],
      commands: { serve: command({ description: "serve it", run: () => {} }) },
    });

    expect(cli.name).toBe("demo");
    expect(info?.version).toBe("1.0.0");
    expect(info?.commands.map((entry) => entry.path)).toEqual([[], ["serve"]]);
    expect(info?.commands[1]?.description).toBe("serve it");
  });

  it("wraps a validator's error with the plugin name", () => {
    expect(() =>
      defineCli({
        name: "demo",
        plugins: [
          {
            name: "strict",
            setup: () => ({
              validate: () => {
                throw new Error("bad tree");
              },
            }),
          },
        ],
      }),
    ).toThrow("buicl: plugin 'strict': bad tree");
  });

  it("lets a plugin manpage renderer win over the wired one", () => {
    const cli = createCli(
      {
        name: "demo",
        plugins: [
          {
            name: "man",
            setup: () => ({ manpage: (info) => `custom ${info.name}\n` }),
          },
        ],
      },
      { manpage: () => "default\n" },
    );
    expect(cli.manpage?.()).toBe("custom demo\n");

    const fallback = createCli({ name: "demo" }, { manpage: () => "default\n" });
    expect(fallback.manpage?.()).toBe("default\n");
  });
});

describe("plugin runtime hooks", () => {
  it("rewrites argv before parsing", async () => {
    const cli = defineCli({
      name: "demo",
      plugins: [
        {
          name: "alias",
          runtime: {
            beforeParse: (argv) =>
              argv[0] === "hi" ? ["hello", ...argv.slice(1)] : undefined,
          },
        },
      ],
      commands: { hello: command({ run: (ctx) => ctx.io.stdout("hello\n") }) },
    });

    expect((await run(cli, ["hi"])).stdout).toBe("hello\n");
  });

  it("chains beforeParse hooks in plugin order", async () => {
    const order: string[] = [];
    const cli = defineCli({
      name: "demo",
      plugins: [
        {
          name: "a",
          runtime: {
            beforeParse: (argv) => {
              order.push("a");
              return [...argv, "a"];
            },
          },
        },
        {
          name: "b",
          runtime: {
            beforeParse: (argv) => {
              order.push("b");
              return [...argv, "b"];
            },
          },
        },
      ],
      commands: {
        show: command({ run: (ctx) => ctx.io.stdout(`${ctx.rest.join(",")}\n`) }),
      },
    });

    const result = await run(cli, ["show", "--"]);
    expect(order).toEqual(["a", "b"]);
    expect(result.stdout).toBe("a,b\n");
  });

  it("applies beforeParse to the completion protocol too", async () => {
    const seen: (readonly string[])[] = [];
    const cli = defineCli({
      name: "demo",
      plugins: [
        {
          name: "spy",
          runtime: {
            beforeParse: (argv) => {
              seen.push(argv);
            },
          },
        },
      ],
      commands: { hello: command({ run: () => {} }) },
    });

    await run(cli, ["__complete", "hello", ""]);
    expect(seen[0]).toEqual(["__complete", "hello", ""]);
  });

  it("replaces parsed values in afterParse", async () => {
    const cli = defineCli({
      name: "demo",
      plugins: [
        {
          name: "defaults",
          runtime: {
            afterParse: (invocation) => ({
              ...invocation,
              values: {
                ...invocation.values,
                name: invocation.values.name ?? "anon",
              },
            }),
          },
        },
      ],
      commands: {
        hello: command({
          args: { name: arg.positional({ required: false }) },
          run: (ctx) => ctx.io.stdout(`${ctx.values.name}\n`),
        }),
      },
    });

    expect((await run(cli, ["hello"])).stdout).toBe("anon\n");
    expect((await run(cli, ["hello", "nana"])).stdout).toBe("nana\n");
  });

  it("rejects an invocation from afterParse", async () => {
    const cli = defineCli({
      name: "demo",
      plugins: [
        {
          name: "guard",
          runtime: {
            afterParse: (invocation) => {
              if (invocation.values.force !== true) throw new UsageError("force is required");
            },
          },
        },
      ],
      commands: {
        go: command({ args: { force: arg.boolean() }, run: () => {} }),
      },
    });

    const result = await run(cli, ["go"]);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("force is required");
  });

  it("routes a beforeParse failure through onError", async () => {
    const cli = defineCli({
      name: "demo",
      hooks: {
        onError: (_error, io) => {
          io.stderr("handled\n");
          return 7;
        },
      },
      plugins: [
        {
          name: "bad",
          runtime: {
            beforeParse: () => {
              throw new Error("boom");
            },
          },
        },
      ],
      commands: { go: command({ run: () => {} }) },
    });

    const result = await run(cli, ["go"]);
    expect(result.code).toBe(7);
    expect(result.stderr).toBe("handled\n");
  });

  it("never fails the completion protocol from beforeParse", async () => {
    const cli = defineCli({
      name: "demo",
      plugins: [
        {
          name: "bad",
          runtime: {
            beforeParse: () => {
              throw new Error("boom");
            },
          },
        },
      ],
      commands: { go: command({ run: () => {} }) },
    });

    const result = await run(cli, ["__complete", "go", ""]);
    expect(result.code).toBe(0);
    expect(result.stdout).toBe("");
    expect(result.stderr).toBe("");
  });

  it("nests hooks with the application outermost", async () => {
    const order: string[] = [];
    const cli = defineCli({
      name: "demo",
      hooks: {
        beforeRun: () => {
          order.push("app:before");
        },
        afterRun: () => {
          order.push("app:after");
        },
      },
      plugins: [
        {
          name: "p1",
          runtime: {
            beforeRun: () => {
              order.push("p1:before");
            },
            afterRun: () => {
              order.push("p1:after");
            },
          },
        },
        {
          name: "p2",
          runtime: {
            beforeRun: () => {
              order.push("p2:before");
            },
            afterRun: () => {
              order.push("p2:after");
            },
          },
        },
      ],
      commands: {
        go: command({
          run: () => {
            order.push("run");
          },
        }),
      },
    });

    await run(cli, ["go"]);
    expect(order).toEqual([
      "app:before",
      "p1:before",
      "p2:before",
      "run",
      "p2:after",
      "p1:after",
      "app:after",
    ]);
  });

  it("still runs afterRun when the command throws", async () => {
    const order: string[] = [];
    const cli = defineCli({
      name: "demo",
      plugins: [
        {
          name: "p",
          runtime: {
            beforeRun: () => {
              order.push("before");
            },
            afterRun: () => {
              order.push("after");
            },
          },
        },
      ],
      commands: {
        boom: command({
          run: () => {
            throw new Error("kaboom");
          },
        }),
      },
    });

    const result = await run(cli, ["boom"]);
    expect(result.code).toBe(1);
    expect(order).toEqual(["before", "after"]);
  });

  it("runs every cleanup even when one afterRun throws", async () => {
    const order: string[] = [];
    const cli = defineCli({
      name: "demo",
      hooks: {
        afterRun: () => {
          order.push("app");
        },
      },
      plugins: [
        {
          name: "p1",
          runtime: {
            afterRun: () => {
              order.push("p1");
            },
          },
        },
        {
          name: "p2",
          runtime: {
            afterRun: () => {
              order.push("p2");
              throw new Error("cleanup failed");
            },
          },
        },
      ],
      commands: {
        go: command({
          run: () => {
            order.push("run");
          },
        }),
      },
    });

    const result = await run(cli, ["go"]);
    expect(result.code).toBe(1);
    expect(order).toEqual(["run", "p2", "p1", "app"]);
    expect(result.stderr).toContain("cleanup failed");
  });

  it("takes the first onError that returns a code", async () => {
    const order: string[] = [];
    const cli = defineCli({
      name: "demo",
      hooks: {
        onError: () => {
          order.push("app");
          return undefined;
        },
      },
      plugins: [
        {
          name: "p1",
          runtime: {
            onError: () => {
              order.push("p1");
              return 9;
            },
          },
        },
        {
          name: "p2",
          runtime: {
            onError: () => {
              order.push("p2");
              return 8;
            },
          },
        },
      ],
      commands: {
        boom: command({
          run: () => {
            throw new Error("kaboom");
          },
        }),
      },
    });

    const result = await run(cli, ["boom"]);
    expect(result.code).toBe(9);
    expect(order).toEqual(["app", "p1"]);
  });

  it("lets the application onError win over plugins", async () => {
    const cli = defineCli({
      name: "demo",
      hooks: { onError: () => 5 },
      plugins: [{ name: "p", runtime: { onError: () => 9 } }],
      commands: {
        boom: command({
          run: () => {
            throw new Error("kaboom");
          },
        }),
      },
    });

    expect((await run(cli, ["boom"])).code).toBe(5);
  });
});

describe("plugin completion", () => {
  it("chains providers and removes duplicates", async () => {
    const cli = defineCli({
      name: "demo",
      complete: () => ["base", "shared"],
      plugins: [{ name: "extra", setup: () => ({ complete: () => ["shared", "extra"] }) }],
      commands: { hello: command({ run: () => {} }) },
    });

    const capture = captureIO();
    expect(await cli.run(["__complete", "hello", ""], { io: capture.io })).toBe(0);
    expect(capture.stdout()).toBe("base\nshared\nextra\n");
  });

  it("keeps the other providers when one throws", async () => {
    const cli = defineCli({
      name: "demo",
      complete: () => ["base"],
      plugins: [
        {
          name: "broken",
          setup: () => ({
            complete: () => {
              throw new Error("boom");
            },
          }),
        },
        { name: "extra", setup: () => ({ complete: () => ["extra"] }) },
      ],
      commands: { hello: command({ run: () => {} }) },
    });

    const capture = captureIO();
    await cli.run(["__complete", "hello", ""], { io: capture.io });
    expect(capture.stdout()).toBe("base\nextra\n");
  });
});

describe("plugin extensions", () => {
  it("definePlugin returns the same object", () => {
    const plugin: Plugin = { name: "p" };
    expect(definePlugin(plugin)).toBe(plugin);
  });

  it("builds runtime hooks from typed settings in setup", async () => {
    const plugin = definePlugin<Args, { prefix: string }>({
      name: "prefix",
      setup: ({ settings }) => ({
        runtime: {
          beforeParse: (argv) => [settings.prefix, ...argv],
        },
      }),
    });

    const cli = defineCli(
      {
        name: "demo",
        plugins: [plugin],
        commands: { hello: command({ run: (ctx) => ctx.io.stdout("hello\n") }) },
      },
      { pluginSettings: { prefix: { prefix: "hello" } } },
    );

    expect((await run(cli, [])).stdout).toBe("hello\n");
  });

  it("requires earlier plugins by name", () => {
    expect(() =>
      defineCli({ name: "demo", plugins: [{ name: "a", requires: ["b"] }] }),
    ).toThrow("buicl: plugin 'a' requires 'b', which is not declared before it");

    const cli = defineCli({
      name: "demo",
      plugins: [{ name: "b" }, { name: "a", requires: ["b"] }],
    });
    expect(cli.plugins).toEqual(["b", "a"]);
  });

  it("builds plugin commands from the final global table", async () => {
    const cli = defineCli({
      name: "demo",
      plugins: [
        {
          name: "a",
          setup: () => ({
            globals: { first: arg.boolean() },
            commands: (cmd) => ({
              show: cmd({
                run: ({ values, io }) => {
                  const seen = values as Record<string, unknown>;
                  io.stdout(`${String(seen.first)}/${String(seen.second)}\n`);
                },
              }),
            }),
          }),
        },
        { name: "b", setup: () => ({ globals: { second: arg.boolean() } }) },
      ],
    });

    expect((await run(cli, ["show", "--first", "--second"])).stdout).toBe("true/true\n");
  });

  it("exposes the applied plugin names", () => {
    expect(defineCli({ name: "demo" }).plugins).toEqual([]);
    expect(
      defineCli({ name: "demo", plugins: [{ name: "a" }, { name: "b" }] }).plugins,
    ).toEqual(["a", "b"]);
  });

  it("shows command metadata to validators", () => {
    let info: PluginCliInfo | undefined;
    defineCli({
      name: "demo",
      examples: [["demo serve", "start serving"]],
      defaultCommand: "serve",
      plugins: [
        {
          name: "inspect",
          setup: () => ({
            validate: (cli) => {
              info = cli;
            },
          }),
        },
      ],
      commands: {
        serve: command({
          description: "serve it",
          aliases: ["s"],
          deprecated: "use up",
          examples: [["demo serve --port 8080", "pick a port"]],
          run: () => {},
        }),
        group: command({ commands: { sub: command({ run: () => {} }) } }),
      },
    });

    expect(info?.defaultCommand).toBe("serve");
    expect(info?.examples).toEqual([["demo serve", "start serving"]]);
    const serve = info?.commands.find((entry) => entry.path[0] === "serve");
    expect(serve?.aliases).toEqual(["s"]);
    expect(serve?.hidden).toBe(false);
    expect(serve?.deprecated).toBe("use up");
    expect(serve?.hasRun).toBe(true);
    expect(serve?.examples).toEqual([["demo serve --port 8080", "pick a port"]]);
    expect(info?.commands.find((entry) => entry.path[0] === "group")?.hasRun).toBe(false);
  });

  it("names the plugin that failed in a command builder", () => {
    expect(() =>
      defineCli({
        name: "demo",
        plugins: [
          {
            name: "bad",
            setup: () => ({
              commands: () => {
                throw new Error("nope");
              },
            }),
          },
        ],
      }),
    ).toThrow("buicl: plugin 'bad': nope");
  });

  it("hands the command outcome to afterRun", async () => {
    const seen: RunOutcome[] = [];
    const cli = defineCli({
      name: "demo",
      hooks: {
        afterRun: (_ctx, outcome) => {
          seen.push(outcome);
        },
      },
      plugins: [
        {
          name: "p",
          runtime: {
            afterRun: (_ctx, outcome) => {
              seen.push(outcome);
            },
          },
        },
      ],
      commands: {
        ok: command({ run: () => 3 }),
        boom: command({
          run: () => {
            throw new Error("kaboom");
          },
        }),
      },
    });

    expect((await run(cli, ["ok"])).code).toBe(3);
    expect(seen).toEqual([{ result: 3 }, { result: 3 }]);

    seen.length = 0;
    expect((await run(cli, ["boom"])).code).toBe(1);
    expect(seen).toHaveLength(2);
    expect(seen[0]?.error).toBeInstanceOf(Error);
    expect(seen[1]?.error).toBeInstanceOf(Error);
  });
});
