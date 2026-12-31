import { describe, expect, it } from "vitest";
import { arg } from "../src/arg.ts";
import { command } from "../src/command.ts";
import { compileCli } from "../src/compile.ts";
import { resolvePath } from "../src/parse/intent.ts";
import { tokenize } from "../src/parse/tokenize.ts";

const cli = compileCli({
  name: "demo",
  version: "1.0.0",
  globals: {
    env: arg.string({ short: "e" }),
    verbose: arg.boolean({ short: "v" }),
  },
  defaultCommand: "serve",
  commands: {
    serve: command({
      args: { port: arg.number({ short: "p" }) },
      run: () => {},
    }),
    build: command({
      args: { mode: arg.string({ short: "m" }) },
      run: () => {},
    }),
    prod: command({ run: () => {} }),
    tag: command({
      commands: {
        add: command({ run: () => {} }),
      },
    }),
  },
});

const pathOf = (argv: readonly string[]): readonly string[] =>
  resolvePath(cli, tokenize(argv));

describe("resolvePath", () => {
  it("resolves a command path", () => {
    expect(pathOf(["build", "--mode", "dev"])).toEqual(["build"]);
    expect(pathOf(["tag", "add", "name"])).toEqual(["tag", "add"]);
  });

  it("does not treat a long option value as a command", () => {
    // `prod` is both the value of the global `--env` and a subcommand name.
    expect(pathOf(["--env", "prod"])).toEqual([]);
    expect(pathOf(["--env=prod"])).toEqual([]);
    expect(pathOf(["build", "--mode", "prod"])).toEqual(["build"]);
  });

  it("does not treat a short option value as a command", () => {
    expect(pathOf(["-e", "prod"])).toEqual([]);
    expect(pathOf(["-eprod"])).toEqual([]);
    // A boolean bundle followed by a value-taking short still consumes it.
    expect(pathOf(["-ve", "prod"])).toEqual([]);
  });

  it("keeps a negative number as an option value", () => {
    expect(pathOf(["serve", "--port", "-33.86"])).toEqual(["serve"]);
  });

  it("skips values for options owned by the default command at the root", () => {
    // `--port` belongs to the default `serve` command; its value `build` is a
    // sibling command name and must not descend into `build`.
    expect(pathOf(["--port", "build"])).toEqual([]);
    expect(pathOf(["-p", "build"])).toEqual([]);
  });

  it("stops at the -- terminator", () => {
    expect(pathOf(["tag", "add", "--", "build"])).toEqual(["tag", "add"]);
  });

  it("leaves an unknown option's following token eligible as a command", () => {
    // Without a spec the arity is unknown, so the historical best-effort
    // behaviour (do not swallow the next token) is preserved.
    expect(pathOf(["--unknown", "prod"])).toEqual(["prod"]);
  });
});
