import { describe, expect, it } from "vitest";
import { arg } from "../src/arg.ts";
import { defineCli } from "../src/cli.ts";
import { command } from "../src/command.ts";
import { displayWidth } from "../src/width.ts";

const cli = defineCli({
  name: "demo",
  version: "1.0.0",
  description: "demo cli",
  commands: {
    hello: command({
      description: "say hello",
      args: {
        name: arg.positional({ description: "who to greet" }),
        loud: arg.boolean({ short: "l", description: "shout" }),
        mode: arg.oneOf(["dev", "prod"], {
          short: "m",
          default: "dev",
          description: "runtime mode",
        }),
        out: arg.string({ required: true, description: "output path" }),
        quiet: arg.boolean({ negatable: false, description: "no output" }),
      },
      examples: [["demo hello world", "greet the world"]],
      run: () => {},
    }),
    tag: command({
      description: "manage tags",
      commands: {
        add: command({ description: "add a tag", run: () => {} }),
        rename: command({ description: "rename a tag", aliases: ["mv"], run: () => {} }),
      },
    }),
    secret: command({ description: "hidden", hidden: true, run: () => {} }),
  },
  examples: [["demo --help", "show this help"]],
  footer: ["Docs: https://example.com"],
});

describe("root help", () => {
  const help = cli.help();

  it("shows the name and version", () => {
    expect(help).toContain("demo v1.0.0");
  });

  it("shows the description", () => {
    expect(help).toContain("demo cli");
  });

  it("shows the usage line", () => {
    expect(help).toContain("USAGE:");
    expect(help).toContain("  demo <command> [options]");
  });

  it("shows root examples", () => {
    expect(help).toContain("EXAMPLES:");
    expect(help).toContain("demo --help");
    expect(help).toContain("show this help");
  });

  it("lists visible commands and skips hidden ones", () => {
    expect(help).toContain("hello");
    expect(help).toContain("tag");
    expect(help).not.toContain("secret");
  });

  it("lists the help command once", () => {
    expect(help.match(/^ {2}help /gmu)?.length).toBe(1);
  });

  it("lists the builtin options", () => {
    expect(help).toContain("-h, --help");
    expect(help).toContain("-V, --version");
  });

  it("prints the footer and the follow-up hint", () => {
    expect(help).toContain("Docs: https://example.com");
    expect(help).toContain("Run `demo help <command>` for a command's options.");
  });

  it("aligns descriptions in one column", () => {
    const lines = help.split("\n").filter((line) => line.startsWith("  ") && line.includes("say"));
    expect(lines).toHaveLength(1);
  });
});

describe("command help", () => {
  const help = cli.help(["hello"]);

  it("titles with the command path", () => {
    expect(help.split("\n")[0]).toBe("demo hello");
  });

  it("shows the description", () => {
    expect(help).toContain("say hello");
  });

  it("shows positional symbols in usage", () => {
    expect(help).toContain("demo hello <name> [options]");
  });

  it("shows arguments", () => {
    expect(help).toContain("ARGUMENTS:");
    expect(help).toContain("who to greet");
  });

  it("shows options with their short form", () => {
    expect(help).toContain("-l, --loud");
    expect(help).toContain("-m, --mode");
  });

  it("shows examples", () => {
    expect(help).toContain("EXAMPLES:");
    expect(help).toContain("demo hello world");
  });

  it("annotates options with choices, defaults, required and negation", () => {
    expect(help).toContain("[choices: dev, prod]");
    expect(help).toContain("[default: dev]");
    expect(help).toContain("(required)");
    expect(help).toContain("[--no-loud]");
    expect(help).not.toContain("[--no-quiet]");
  });
});

describe("group help", () => {
  const help = cli.help(["tag"]);

  it("shows subcommands", () => {
    expect(help).toContain("add a tag");
    expect(help).toContain("rename a tag");
  });

  it("shows a command usage line", () => {
    expect(help).toContain("demo tag <command> [options]");
  });

  it("does not list the aliases as separate commands", () => {
    expect(help.match(/^ {2}mv /gmu)).toBeNull();
  });

  it("marks aliases on the command they belong to", () => {
    expect(help).toContain("(aliases: mv)");
  });
});

describe("aliases", () => {
  it("resolves an alias path", () => {
    expect(cli.help(["tag", "mv"])).toContain("rename a tag");
  });
});

describe("errors", () => {
  it("rejects an unknown path", () => {
    expect(() => cli.help(["nope"])).toThrow(/unknown command 'nope'/);
  });

  it("uses the CLI's message catalog", () => {
    const localized = defineCli({
      name: "demo",
      messages: { unknownCommand: (name) => `commande inconnue '${name}'` },
      commands: { run: command({ run: () => {} }) },
    });
    expect(() => localized.help(["nope"])).toThrow(/commande inconnue 'nope'/);
  });
});

describe("wrapping", () => {
  const wrapping = defineCli({
    name: "demo",
    commands: {
      hello: command({
        description:
          "say hello to someone, with a description long enough to need wrapping at a narrow width",
        args: {
          name: arg.positional({ description: "who to greet, described at some length" }),
        },
        run: () => {},
      }),
    },
  });

  const fits = (text: string, width: number): void => {
    for (const line of text.split("\n")) expect(displayWidth(line)).toBeLessThanOrEqual(width);
  };

  it("wraps to the requested width", () => {
    fits(wrapping.help([], { width: 40 }), 40);
    fits(wrapping.help(["hello"], { width: 40 }), 40);
  });

  it("wraps at 80 cells by default", () => {
    fits(`${wrapping.help([], { color: false })}\n${wrapping.help(["hello"])}`, 80);
  });

  it("keeps Japanese text within the width", () => {
    const japanese = defineCli({
      name: "demo",
      commands: {
        greet: command({
          description: "日本語の説明文です。長い説明もセル幅で正しく折り返されます。",
          run: () => {},
        }),
      },
    });
    fits(japanese.help([], { width: 30 }), 30);
  });
});

describe("long labels", () => {
  const long = defineCli({
    name: "demo",
    commands: {
      run: command({
        args: {
          thisIsAnExtremelyLongOptionNameForTesting: arg.string({
            description: "a description long enough to wrap over several lines in the help table",
          }),
        },
        run: () => {},
      }),
    },
  });

  it("aligns wrapped lines under a label wider than the column cap", () => {
    const lines = long.help(["run"], { width: 80 }).split("\n");
    const start = lines.findIndex((line) =>
      line.includes("--this-is-an-extremely-long-option-name-for-testing"),
    );
    expect(start).toBeGreaterThan(-1);

    const first = lines[start] ?? "";
    const column = first.indexOf("a description");
    expect(column).toBeGreaterThan(30);

    const continuation: string[] = [];
    for (const line of lines.slice(start + 1)) {
      const indent = line.length - line.trimStart().length;
      if (line.trim() === "" || indent <= 2) break;
      continuation.push(line);
    }

    expect(continuation.length).toBeGreaterThan(0);
    for (const line of continuation) {
      expect(line.length - line.trimStart().length).toBe(column);
    }
  });
});

describe("colour", () => {
  it("is off by default", () => {
    expect(cli.help()).not.toContain("\u001b[");
  });

  it("can be turned on", () => {
    expect(cli.help([], { color: true })).toContain("\u001b[");
  });
});
