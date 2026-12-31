import { describe, expect, it } from "vitest";
import { arg } from "../src/arg.ts";
import { command } from "../src/command.ts";
import { compileCli } from "../src/compile.ts";
import {
  InvalidValueError,
  UnknownCommandError,
  UnknownOptionError,
  UsageError,
} from "../src/errors.ts";
import { parseArgv } from "../src/parse/resolve.ts";

const cli = compileCli({
  name: "demo",
  version: "1.2.3",
  commands: {
    hello: command({
      args: {
        name: arg.positional(),
        loud: arg.boolean({ short: "l" }),
        verbose: arg.boolean({ short: "v" }),
      },
      run: () => {},
    }),
    build: command({
      args: {
        target: arg.positional(),
        extra: arg.positional({ multiple: true }),
        out: arg.string({ short: "o" }),
        mode: arg.oneOf(["dev", "prod"], { default: "dev" }),
        port: arg.number({ short: "p", min: 1, max: 65535 }),
        tags: arg.string({ short: "t", multiple: true }),
        dryRun: arg.boolean({ description: "write nothing" }),
        fast: arg.boolean({ default: false }),
      },
      run: () => {},
    }),
    tag: command({
      commands: {
        add: command({ args: { name: arg.positional() }, run: () => {} }),
      },
    }),
    copy: command({
      args: {
        source: arg.positional({ required: false }),
        destination: arg.positional(),
      },
      run: () => {},
    }),
    serve: command({
      args: { host: arg.positional({ default: "localhost" }) },
      run: () => {},
    }),
    echo: command({ run: () => {} }),
    ls: command({ aliases: ["list"], run: () => {} }),
    strict: command({
      args: { token: arg.string({ short: "k", required: true }) },
      run: () => {},
    }),
    bundle: command({
      args: { verbose: arg.boolean({ short: "v" }), quiet: arg.boolean({ short: "q" }) },
      run: () => {},
    }),
    passthru: command({
      passthrough: true,
      args: { verbose: arg.boolean({ short: "v" }), name: arg.positional({ required: false }) },
      run: () => {},
    }),
  },
});

const parse = (argv: readonly string[]) => parseArgv(cli, argv);

describe("routing", () => {
  it("resolves a leaf command", () => {
    const result = parse(["hello", "world"]);
    expect(result.path).toEqual(["hello"]);
    expect(result.values).toEqual({ name: "world" });
  });

  it("resolves nested commands", () => {
    const result = parse(["tag", "add", "foo"]);
    expect(result.path).toEqual(["tag", "add"]);
    expect(result.values.name).toBe("foo");
  });

  it("resolves aliases to the canonical name", () => {
    expect(parse(["list"]).path).toEqual(["ls"]);
  });

  it("leaves a group without a run function", () => {
    const result = parse(["tag"]);
    expect(result.node.run).toBeUndefined();
  });

  it("rejects an unknown command with a suggestion", () => {
    expect(() => parse(["helo"])).toThrow(UnknownCommandError);
    expect(() => parse(["helo"])).toThrow(/did you mean 'hello'/);
  });

  it("keeps extra positionals for the command to interpret", () => {
    const result = parse(["echo", "a", "b"]);
    expect(result.positionals).toEqual(["a", "b"]);
  });
});

describe("long options", () => {
  it("accepts --name value", () => {
    expect(parse(["build", "app", "--out", "dist"]).values.out).toBe("dist");
  });

  it("accepts --name=value", () => {
    expect(parse(["build", "app", "--out=dist"]).values.out).toBe("dist");
  });

  it("keeps an empty inline value", () => {
    expect(parse(["build", "app", "--out="]).values.out).toBe("");
  });

  it("negates a boolean with --no-name", () => {
    expect(parse(["build", "app", "--no-dry-run"]).values.dryRun).toBe(false);
  });

  it("rejects --no-name for a boolean that opted out", () => {
    const strict = compileCli({
      name: "x",
      commands: {
        run: command({
          args: { color: arg.boolean({ negatable: false }) },
          run: () => {},
        }),
      },
    });
    expect(() => parseArgv(strict, ["run", "--no-color"])).toThrow(UnknownOptionError);
  });

  it("rejects a value on a boolean", () => {
    expect(() => parse(["hello", "world", "--loud=true"])).toThrow(/does not take a value/);
  });

  it("suggests a close option", () => {
    expect(() => parse(["build", "app", "--ou", "x"])).toThrow(/did you mean '--out'/);
  });

  it("reports a missing value", () => {
    expect(() => parse(["build", "app", "--out", "--mode"])).toThrow(/needs a value/);
  });

  it("accepts a negative number as a value", () => {
    expect(parse(["hello", "-33.86"]).values.name).toBe("-33.86");
  });

  it("accepts a negative number as an option value", () => {
    expect(parse(["build", "app", "--out", "-33.86"]).values.out).toBe("-33.86");
    expect(parse(["build", "app", "-o", "-33.86"]).values.out).toBe("-33.86");
  });

  it("accepts a negative decimal without a leading zero", () => {
    expect(parse(["hello", "-.5"]).values.name).toBe("-.5");
    expect(parse(["build", "app", "--out", "-.5"]).values.out).toBe("-.5");
  });

  it("lets a parent option flow into the subcommand", () => {
    const scoped = compileCli({
      name: "x",
      globals: { json: arg.boolean() },
      commands: {
        tag: command({
          args: { mode: arg.string(), verbose: arg.boolean() },
          commands: {
            add: command({ args: { force: arg.boolean() }, run: () => {} }),
          },
        }),
      },
    });

    expect(parseArgv(scoped, ["tag", "--mode", "hello", "add"]).values.mode).toBe("hello");
    expect(parseArgv(scoped, ["tag", "add", "--mode", "hello"]).values.mode).toBe("hello");
    expect(parseArgv(scoped, ["tag", "--verbose", "add"]).values.verbose).toBe(true);
    // Globals are inherited by reference and may be typed before the command.
    expect(parseArgv(scoped, ["--json", "tag", "add"]).values.json).toBe(true);
  });

  it("rejects an unknown short option instead of swallowing it as a value", () => {
    expect(() => parse(["hello", "-L"])).toThrow(UnknownOptionError);
    expect(() => parse(["hello", "world", "-z"])).toThrow(UnknownOptionError);
  });
});

describe("short options", () => {
  it("accepts -x value", () => {
    expect(parse(["build", "app", "-o", "dist"]).values.out).toBe("dist");
  });

  it("accepts -x=value", () => {
    expect(parse(["build", "app", "-o=dist"]).values.out).toBe("dist");
  });

  it("accepts an attached value, -xvalue", () => {
    expect(parse(["build", "app", "-odist"]).values.out).toBe("dist");
  });

  it("expands a boolean bundle", () => {
    expect(parse(["bundle", "-vq"]).values).toEqual({ verbose: true, quiet: true });
  });

  it("allows a value-taking option after booleans in a bundle", () => {
    expect(parse(["hello", "world", "-lv"]).values).toEqual({
      name: "world",
      loud: true,
      verbose: true,
    });
  });

  it("assigns an inline value to the last option of a bundle", () => {
    const bundled = compileCli({
      name: "x",
      commands: {
        go: command({
          args: { verbose: arg.boolean({ short: "v" }), name: arg.string({ short: "n" }) },
          run: () => {},
        }),
      },
    });

    expect(parseArgv(bundled, ["go", "-vn=5"]).values).toEqual({ verbose: true, name: "5" });
    expect(() => parseArgv(bundled, ["go", "-v=5"])).toThrow(/does not take a value/);
  });
});

describe("repeated options", () => {
  it("accumulates values", () => {
    expect(parse(["build", "app", "-t", "a", "-t", "b"]).values.tags).toEqual(["a", "b"]);
  });

  it("requires one when marked required", () => {
    expect(() => parse(["strict"])).toThrow(/option '-k, --token' is required/);
  });

  it("accepts the required value", () => {
    expect(parse(["strict", "-k", "abc"]).values.token).toBe("abc");
  });
});

describe("values", () => {
  it("coerces numbers", () => {
    expect(parse(["build", "app", "-p", "8080"]).values.port).toBe(8080);
  });

  it("rejects a non-number", () => {
    expect(() => parse(["build", "app", "-p", "http"])).toThrow(InvalidValueError);
  });

  it("enforces min", () => {
    expect(() => parse(["build", "app", "-p", "0"])).toThrow(/at least 1/);
  });

  it("enforces max", () => {
    expect(() => parse(["build", "app", "-p", "70000"])).toThrow(/at most 65535/);
  });

  it("applies defaults", () => {
    const values = parse(["build", "app"]).values;
    expect(values.mode).toBe("dev");
    expect(values.fast).toBe(false);
    expect(values.port).toBeUndefined();
  });

  it("rejects a value outside choices", () => {
    expect(() => parse(["build", "app", "--mode", "staging"])).toThrow(/must be one of dev, prod/);
  });
});

describe("positionals", () => {
  it("requires a single positional", () => {
    expect(() => parse(["hello"])).toThrow(/missing required argument '<name>'/);
  });

  it("names the positional that is actually missing", () => {
    const two = compileCli({
      name: "x",
      commands: {
        a: command({
          args: { p: arg.positional(), q: arg.positional() },
          run: () => {},
        }),
      },
    });

    expect(() => parseArgv(two, ["a"])).toThrow(/missing required argument '<p>'/);
    expect(() => parseArgv(two, ["a", "one"])).toThrow(/missing required argument '<q>'/);
    expect(parseArgv(two, ["a", "one", "two"]).values).toEqual({ p: "one", q: "two" });
  });

  it("keeps a repeated positional, empty when unmatched", () => {
    expect(parse(["build", "app"]).values.extra).toEqual([]);
  });

  it("collects a repeated positional", () => {
    expect(parse(["build", "app", "one", "two"]).values.extra).toEqual(["one", "two"]);
  });

  it("does not let an optional positional steal a required one", () => {
    expect(parse(["copy", "dest"]).values).toEqual({ destination: "dest" });
  });

  it("fills both when there are enough", () => {
    expect(parse(["copy", "src", "dest"]).values).toEqual({
      source: "src",
      destination: "dest",
    });
  });

  it("applies a positional default", () => {
    expect(parse(["serve"]).values.host).toBe("localhost");
    expect(parse(["serve", "0.0.0.0"]).values.host).toBe("0.0.0.0");
  });
});

describe("passthrough", () => {
  it("collects unknown long options verbatim", () => {
    const result = parse(["passthru", "--unknown", "value"]);
    expect(result.passthrough).toEqual(["--unknown"]);
    expect(result.values.name).toBe("value");
  });

  it("keeps an inline value attached", () => {
    expect(parse(["passthru", "--unknown=1"]).passthrough).toEqual(["--unknown=1"]);
  });

  it("collects unknown short options and keeps known ones", () => {
    const result = parse(["passthru", "-z", "-v"]);
    expect(result.passthrough).toEqual(["-z"]);
    expect(result.values.verbose).toBe(true);
  });

  it("keeps an unknown bundle whole instead of applying half of it", () => {
    const result = parse(["passthru", "-vz"]);
    expect(result.passthrough).toEqual(["-vz"]);
    expect(result.values.verbose).toBeUndefined();
  });

  it("preserves the typed order", () => {
    expect(parse(["passthru", "--a", "-z", "--b"]).passthrough).toEqual(["--a", "-z", "--b"]);
  });

  it("still treats a negative number as a positional", () => {
    const result = parse(["passthru", "-33.86"]);
    expect(result.passthrough).toEqual([]);
    expect(result.values.name).toBe("-33.86");
  });
});

describe("--", () => {
  it("stops option parsing", () => {
    const result = parse(["build", "app", "--", "--out", "x"]);
    expect(result.values.out).toBeUndefined();
    expect(result.rest).toEqual(["--out", "x"]);
  });
});

describe("builtins", () => {
  it("lets --help win over a missing required option", () => {
    const result = parse(["strict", "--help"]);
    expect(result.help).toBe(true);
    expect(() => parse(["strict"])).toThrow(/is required/);
  });

  it("lets --version win over a missing positional", () => {
    expect(parse(["hello", "--version"]).version).toBe(true);
  });

  it("lets --help and --version win over unknown commands and bad values", () => {
    expect(parse(["--help", "bogus"]).help).toBe(true);
    expect(parse(["--version", "bogus"]).version).toBe(true);
    expect(parse(["build", "app", "-p", "http", "--help"]).help).toBe(true);
    expect(parse(["build", "app", "-p", "http", "--help"]).path).toEqual(["build"]);
  });

  it("lets a bundled short help flag win over a bad option value", () => {
    // `-vh` unpacks to `-v -h`; the bad number fails coercion after the walk
    // decoded the help occurrence, so help must still win.
    const local = compileCli({
      name: "demo",
      commands: {
        serve: command({
          args: {
            verbose: arg.boolean({ short: "v" }),
            port: arg.number({ short: "p" }),
          },
          run: () => {},
        }),
      },
    });
    const result = parseArgv(local, ["serve", "--port", "nope", "-vh"]);
    expect(result.help).toBe(true);
    expect(result.path).toEqual(["serve"]);
  });

  it("recognises help and version at the front of a short bundle", () => {
    expect(parse(["-hv"]).help).toBe(true);
    expect(parse(["-hV"]).help).toBe(true);
  });

  it("has no --version on a versionless CLI", () => {
    const versionless = compileCli({
      name: "x",
      commands: { a: command({ run: () => {} }) },
    });

    expect(versionless.longs.has("version")).toBe(false);
    expect(() => parseArgv(versionless, ["--version"])).toThrow(UnknownOptionError);
    expect(() => parseArgv(versionless, ["-V"])).toThrow(UnknownOptionError);
  });

  it("exposes --help without leaking it into values", () => {
    const result = parse(["hello", "world", "--help"]);
    expect(result.help).toBe(true);
    expect(Object.keys(result.values)).not.toContain("help");
  });

  it("exposes --version", () => {
    expect(parse(["--version"]).version).toBe(true);
  });

  it("rejects --no-help", () => {
    expect(() => parse(["hello", "world", "--no-help"])).toThrow(UnknownOptionError);
  });
});

describe("definition errors", () => {
  it("rejects a reserved name", () => {
    expect(() =>
      compileCli({
        name: "x",
        commands: { a: command({ args: { help: arg.boolean() }, run: () => {} }) },
      }),
    ).toThrow(/reserved/);
  });

  it("rejects a duplicate short", () => {
    expect(() =>
      compileCli({
        name: "x",
        commands: {
          a: command({
            args: { one: arg.string({ short: "s" }), two: arg.string({ short: "s" }) },
            run: () => {},
          }),
        },
      }),
    ).toThrow(/used by 'one' and 'two'/);
  });

  it("rejects a repeated positional that is not last", () => {
    expect(() =>
      compileCli({
        name: "x",
        commands: {
          a: command({
            args: { many: arg.positional({ multiple: true }), last: arg.positional() },
            run: () => {},
          }),
        },
      }),
    ).toThrow(/cannot follow a repeated positional/);
  });

  it("rejects positionals on a command with subcommands", () => {
    expect(() =>
      compileCli({
        name: "x",
        commands: {
          a: command({
            args: { path: arg.positional() },
            commands: { b: command({ run: () => {} }) },
            run: () => {},
          }),
        },
      }),
    ).toThrow(/cannot declare positional arguments/);
  });

  it("rejects required with default", () => {
    expect(() =>
      compileCli({
        name: "x",
        commands: {
          a: command({
            args: { flag: arg.string({ required: true, default: "y" }) },
            run: () => {},
          }),
        },
      }),
    ).toThrow(/both required and defaulted/);
  });

  it("rejects an argument name starting with an uppercase letter", () => {
    expect(() =>
      compileCli({
        name: "x",
        commands: {
          a: command({
            args: { Foo: arg.string() },
            run: () => {},
          }),
        },
      }),
    ).toThrow(/camelCase/);
  });

  it("rejects a repeated alias", () => {
    expect(() =>
      compileCli({
        name: "x",
        commands: {
          a: command({ aliases: ["z", "z"], run: () => {} }),
        },
      }),
    ).toThrow(/listed more than once/);
  });

  it("rejects a required positional with a default", () => {
    expect(() =>
      compileCli({
        name: "x",
        commands: {
          a: command({
            args: { file: arg.positional({ required: true, default: "y" }) },
            run: () => {},
          }),
        },
      }),
    ).toThrow(/both required and defaulted/);
  });

  it("rejects a duplicate command name", () => {
    expect(() =>
      compileCli({
        name: "x",
        commands: {
          a: command({ aliases: ["b"], run: () => {} }),
          b: command({ run: () => {} }),
        },
      }),
    ).toThrow(/command name 'b'/);
  });
});

describe("usage errors", () => {
  it("are UsageError instances", () => {
    expect(() => parse(["hello"])).toThrow(UsageError);
  });
});

describe("extended argument kinds", () => {
  const extra = compileCli({
    name: "extra",
    commands: {
      go: command({
        args: {
          verbose: arg.count({ short: "v" }),
          url: arg.custom({ parse: (raw) => new URL(raw), placeholder: "url" }),
          name: arg.string({ min: 2, max: 4, pattern: /^[a-z]+$/ }),
          port: arg.number({ env: "PORT", min: 1 }),
          debug: arg.boolean({ env: ["DEBUG", "VERBOSE"] }),
          level: arg.count({ env: "LEVEL" }),
          tags: arg.string({ env: "TAGS", multiple: true }),
          old: arg.string({ deprecated: "use --name" }),
          file: arg.positional({ choices: ["a", "b"], required: false }),
        },
        run: () => {},
      }),
    },
  });

  it("counts repeated switches", () => {
    expect(parseArgv(extra, ["go", "-vvv"]).values.verbose).toBe(3);
    expect(parseArgv(extra, ["go", "--verbose", "--verbose"]).values.verbose).toBe(2);
    expect(parseArgv(extra, ["go"]).values.verbose).toBe(0);
  });

  it("parses custom values and reports failures", () => {
    const value = parseArgv(extra, ["go", "--url", "https://example.com"]).values.url;
    expect(value).toBeInstanceOf(URL);
    expect(() => parseArgv(extra, ["go", "--url", "nope"])).toThrow(InvalidValueError);
  });

  it("checks string length and pattern", () => {
    expect(parseArgv(extra, ["go", "--name", "abc"]).values.name).toBe("abc");
    expect(() => parseArgv(extra, ["go", "--name", "a"])).toThrow(/at least 2/);
    expect(() => parseArgv(extra, ["go", "--name", "abcde"])).toThrow(/at most 4/);
    expect(() => parseArgv(extra, ["go", "--name", "ABCD"])).toThrow(/does not match/);
  });

  it("checks positional choices", () => {
    expect(parseArgv(extra, ["go", "a"]).values.file).toBe("a");
    expect(() => parseArgv(extra, ["go", "z"])).toThrow(/must be one of/);
  });

  it("falls back to the environment", () => {
    const values = parseArgv(extra, ["go"], {
      PORT: "8080",
      DEBUG: "yes",
      LEVEL: "2",
      TAGS: "one",
    }).values;
    expect(values.port).toBe(8080);
    expect(values.debug).toBe(true);
    expect(values.level).toBe(2);
    expect(values.tags).toEqual(["one"]);
  });

  it("prefers the command line over the environment", () => {
    expect(parseArgv(extra, ["go", "--port", "9000"], { PORT: "8080" }).values.port).toBe(9000);
    expect(parseArgv(extra, ["go", "--no-debug"], { DEBUG: "1" }).values.debug).toBe(false);
  });

  it("rejects an invalid environment value", () => {
    expect(() => parseArgv(extra, ["go"], { PORT: "nope" })).toThrow(/environment variable 'PORT'/);
    expect(() => parseArgv(extra, ["go"], { DEBUG: "maybe" })).toThrow(/expected a boolean/);
  });

  it("collects deprecation warnings", () => {
    expect(parseArgv(extra, ["go", "--old", "x"]).deprecations).toEqual([
      "option '--old' is deprecated: use --name",
    ]);
    expect(parseArgv(extra, ["go"]).deprecations).toEqual([]);
  });
});

describe("command deprecation warnings", () => {
  const legacy = compileCli({
    name: "legacy",
    commands: {
      old: command({
        deprecated: "use new",
        commands: { sub: command({ run: () => {} }) },
      }),
      new: command({ run: () => {} }),
    },
  });

  it("warns for a deprecated ancestor, not only the command that ran", () => {
    expect(parseArgv(legacy, ["old", "sub"]).deprecations).toEqual([
      "command 'old' is deprecated: use new",
    ]);
  });

  it("does not warn for a command that is not deprecated", () => {
    expect(parseArgv(legacy, ["new"]).deprecations).toEqual([]);
  });
});
