import { spawnSync } from "node:child_process";
import type { Args, Cli, CliConfig, Shell } from "@buicl/core";
import { arg, command, UsageError } from "@buicl/core";
import { createCli } from "@buicl/core/internal";
import { captureIO } from "@buicl/testing";
import { describe, expect, it } from "vitest";
import { renderCompletion, SUPPORTED_SHELLS } from "../src/completion.ts";

const defineCli = <const G extends Args = Args>(
  config: CliConfig<G>,
): Cli & Required<Pick<Cli, "completion">> =>
  createCli(config, { completion: renderCompletion }) as Cli & Required<Pick<Cli, "completion">>;

const cli = defineCli({
  name: "demo",
  version: "1.0.0",
  commands: {
    hello: command({
      description: "say hello",
      args: {
        name: arg.positional(),
        loud: arg.boolean({ short: "l", description: "shout" }),
        mode: arg.oneOf(["dev", "prod"], { description: "runtime mode" }),
      },
      run: () => {},
    }),
    tag: command({
      description: "manage tags",
      commands: {
        add: command({ description: "add a tag", run: () => {} }),
        rename: command({ description: "rename a tag", aliases: ["mv"], run: () => {} }),
      },
    }),
  },
});

const bash = cli.completion("bash");

const bashAvailable = spawnSync("bash", ["-c", "true"]).status === 0;
const zshAvailable = spawnSync("zsh", ["-c", "true"]).status === 0;

/** Source a generated script and return what Bash completes for `words`. */
const runCompletion = (script: string, words: readonly string[]) => {
  const harness = [
    script,
    `COMP_WORDS=(${words.map((word) => `'${word.replace(/'/g, "'\\''")}'`).join(" ")})`,
    `COMP_CWORD=${words.length - 1}`,
    `COMP_WORDBREAKS=$' \\t\\n\\'\\"@><=;|&(:'`,
    "_demo",
    'printf "%s\\n" "${COMPREPLY[@]}"',
  ].join("\n");
  // Feed the harness through stdin: passing it via `-c` mangles backslashes on
  // Windows, where the argument crosses the MSYS command-line conversion.
  return spawnSync("bash", ["--norc", "--noprofile"], {
    input: harness,
    encoding: "utf8",
    env: { ...process.env, LC_ALL: "C", LANG: "C" },
  });
};

describe("bash", () => {
  it("registers a completion function", () => {
    expect(bash).toContain("_demo() {");
    expect(bash).toContain("complete -F _demo demo");
  });

  it("completes root commands and builtins", () => {
    expect(bash).toMatch(/""\) COMPREPLY=.*compgen -W "hello tag help --help --version"/);
  });

  it("walks into a subcommand", () => {
    expect(bash).toContain('":hello") path="hello"');
    expect(bash).toContain('"tag:add") path="tag add"');
  });

  it("offers the implicit help command at nested levels", () => {
    expect(bash).toContain('"tag") COMPREPLY=( $(compgen -W "add rename mv help');
  });

  it("resolves aliases to the canonical path", () => {
    expect(bash).toContain('"tag:mv") path="tag rename"');
  });

  it("offers negated booleans", () => {
    expect(bash).toContain("--no-loud");
  });

  it("completes an option's choices", () => {
    expect(bash).toContain(
      '"hello:--mode") COMPREPLY=( $(compgen -W "dev prod" -- "$cur") ); return ;;',
    );
  });

  it.skipIf(!bashAvailable)("is valid bash syntax", () => {
    const result = spawnSync("bash", ["-n"], { input: bash, encoding: "utf8" });
    expect(result.status).toBe(0);
  });

  it.skipIf(!bashAvailable)("skips an option value that equals a command name", () => {
    const valueCli = defineCli({
      name: "demo",
      globals: {
        env: arg.string({ short: "e" }),
        verbose: arg.boolean({ short: "v" }),
      },
      commands: {
        prod: command({
          args: { only: arg.boolean({ description: "prod only" }) },
          run: () => {},
        }),
        build: command({ run: () => {} }),
      },
    });
    const script = valueCli.completion("bash");

    // `--env prod`: `prod` is the option's value, not the `prod` subcommand,
    // so completion stays at the root and must not offer prod-only options.
    const long = runCompletion(script, ["demo", "--env", "prod", ""]);
    expect(long.stderr).toBe("");
    expect(long.stdout).toContain("build");
    expect(long.stdout).not.toContain("--only");

    // Same for a standalone short and a boolean bundle ending in the value short.
    const short = runCompletion(script, ["demo", "-e", "prod", ""]);
    expect(short.stdout).toContain("build");
    expect(short.stdout).not.toContain("--only");

    const bundled = runCompletion(script, ["demo", "-ve", "prod", ""]);
    expect(bundled.stdout).toContain("build");
    expect(bundled.stdout).not.toContain("--only");

    // A real subcommand still descends and offers its own option.
    const descended = runCompletion(script, ["demo", "prod", ""]);
    expect(descended.stdout).toContain("--only");
    expect(descended.stdout).not.toContain("build");
  });

  it.skipIf(!bashAvailable)("keeps quotes and backslashes in completed choices", () => {
    const tricky = defineCli({
      name: "demo",
      commands: {
        pick: command({
          args: { mode: arg.oneOf(['a"b', "back\\slash"]) },
          run: () => {},
        }),
      },
    });
    const result = runCompletion(tricky.completion("bash"), ["demo", "pick", "--mode", ""]);
    expect(result.stderr).toBe("");
    expect(result.stdout).toContain('a"b');
    expect(result.stdout).toContain("back\\slash");
  });

  it.skipIf(!bashAvailable)("does not execute command substitutions in completed choices", () => {
    const tricky = defineCli({
      name: "demo",
      commands: {
        pick: command({
          args: { mode: arg.oneOf(["$(echo${IFS}MARK>&2)", "safe"]) },
          run: () => {},
        }),
      },
    });
    const result = runCompletion(tricky.completion("bash"), ["demo", "pick", "--mode", ""]);
    expect(result.stderr).toBe("");
    expect(result.stdout).toContain("$(echo${IFS}MARK>&2)");
  });
});

describe("zsh", () => {
  const zsh = cli.completion("zsh");

  it("declares the compdef header", () => {
    expect(zsh.startsWith("#compdef demo")).toBe(true);
  });

  it.skipIf(!zshAvailable)("is valid zsh syntax", () => {
    const result = spawnSync("zsh", ["-n"], { input: zsh, encoding: "utf8" });
    expect(result.status, result.stderr).toBe(0);
  });

  it.skipIf(!zshAvailable)("is valid zsh syntax with value options", () => {
    const valueCli = defineCli({
      name: "demo",
      globals: { env: arg.string({ short: "e" }) },
      commands: { prod: command({ run: () => {} }) },
    });
    const result = spawnSync("zsh", ["-n"], {
      input: valueCli.completion("zsh"),
      encoding: "utf8",
    });
    expect(result.status, result.stderr).toBe(0);
  });

  it("describes commands with _describe", () => {
    expect(zsh).toContain("_describe -t commands");
    expect(zsh).toContain("'hello:say hello'");
  });

  it("walks into a nested command", () => {
    expect(zsh).toContain('"tag:add") path="tag add"');
  });

  it("describes options", () => {
    expect(zsh).toContain("'--loud:shout'");
  });

  it("completes an option's choices", () => {
    expect(zsh).toContain("compadd -- 'dev' 'prod'");
  });

  it("quotes choice values instead of expanding them", () => {
    const tricky = defineCli({
      name: "demo",
      commands: {
        pick: command({
          args: { mode: arg.oneOf(["$(touch pwned)", "it's"]) },
          run: () => {},
        }),
      },
    });
    const script = tricky.completion("zsh");
    expect(script).toContain("'$(touch pwned)'");
    expect(script).toContain("'it'\\''s'");
  });
});

describe("fish", () => {
  const fish = cli.completion("fish");

  it("disables file completion only without positionals", () => {
    // `hello` takes a positional, so file completion must stay on.
    expect(fish).not.toContain("complete -c demo -f");
  });

  it("completes root commands", () => {
    expect(fish).toContain("-n '__fish_use_subcommand' -a 'hello' -d 'say hello'");
  });

  it("scopes options to their command", () => {
    expect(fish).toContain("-n '__fish_seen_subcommand_from hello' -l loud -s l -d 'shout'");
  });

  it("marks value-taking options", () => {
    expect(fish).toContain(String.raw`-l mode -r -a '\'dev\' \'prod\'' -d 'runtime mode'`);
  });

  it("lists aliases", () => {
    expect(fish).toContain("-a 'mv' -d 'rename a tag'");
  });

  it("scopes nested options by canonical name and alias alike", () => {
    // `rename`'s options must be offered after `tag mv` as well as `tag rename`.
    const scoped = defineCli({
      name: "demo",
      commands: {
        tag: command({
          commands: {
            rename: command({
              aliases: ["mv"],
              args: { force: arg.boolean({ short: "f", description: "overwrite" }) },
              run: () => {},
            }),
          },
        }),
      },
    });
    expect(scoped.completion("fish")).toContain(
      "-n '__fish_seen_subcommand_from rename mv' -l force -s f -d 'overwrite'",
    );
  });

  it("does not offer hidden commands", () => {
    const withHidden = defineCli({
      name: "demo",
      commands: {
        visible: command({ run: () => {} }),
        secret: command({ hidden: true, run: () => {} }),
      },
    });
    // The name may still appear in path-transition labels; it must not be
    // offered as a candidate.
    expect(withHidden.completion("bash")).not.toMatch(/compgen -W "[^"]*\bsecret\b/);
    expect(withHidden.completion("zsh")).not.toContain("'secret:");
    expect(withHidden.completion("fish")).not.toContain("-a 'secret'");
  });

  it("escapes choices for both the script and complete's own list parsing", () => {
    const tricky = defineCli({
      name: "demo",
      commands: {
        pick: command({
          args: { mode: arg.string({ choices: ["it's", "back\\", "two words"] }) },
          run: () => {},
        }),
      },
    });
    // One level for `complete -a` (which re-parses its argument as a word
    // list), one for the fish script itself.
    expect(tricky.completion("fish")).toContain(
      String.raw`-a '\'it\\\'s\' \'back\\\\\' \'two words\''`,
    );
  });
});

describe("dynamic completion", () => {
  const dynamic = defineCli({
    name: "demo",
    complete: () => ["alpha", "beta"],
    commands: { hello: command({ run: () => {} }) },
  });

  it("calls __complete from every shell", () => {
    for (const shell of SUPPORTED_SHELLS) {
      expect(dynamic.completion(shell)).toContain("__complete");
    }
  });

  it("is absent without a provider", () => {
    for (const shell of SUPPORTED_SHELLS) {
      expect(cli.completion(shell)).not.toContain("__complete");
    }
  });

  it.skipIf(!bashAvailable)("generates valid bash syntax", () => {
    const result = spawnSync("bash", ["-n"], {
      input: dynamic.completion("bash"),
      encoding: "utf8",
    });
    expect(result.status).toBe(0);
  });
});

describe("api", () => {
  it("supports every advertised shell", () => {
    for (const shell of SUPPORTED_SHELLS) {
      expect(cli.completion(shell)).toContain("demo");
    }
  });

  it("rejects an unknown shell", () => {
    expect(() => cli.completion("nushell" as Shell)).toThrow(UsageError);
  });

  it("is reachable from a command through the context", async () => {
    const script = defineCli({
      name: "demo",
      commands: {
        completion: command({
          args: { shell: arg.oneOf(["bash", "zsh", "fish"], { required: true }) },
          run: ({ values, io, completion }) => {
            if (completion === undefined) throw new Error("completion is not wired");
            io.stdout(completion(values.shell));
          },
        }),
      },
    });

    const capture = captureIO();
    const code = await script.run(["completion", "--shell", "fish"], { io: capture.io });
    expect(code).toBe(0);
    expect(capture.stdout()).toContain("complete -c demo");
  });

  it("includes global options", () => {
    const withGlobalOptions = defineCli({
      name: "demo",
      globals: { json: arg.boolean({ description: "json" }) },
      commands: { hello: command({ run: () => {} }) },
    });
    for (const shell of SUPPORTED_SHELLS) {
      expect(withGlobalOptions.completion(shell)).toContain("json");
    }
  });

  it("does not advertise --version when there is none", () => {
    const versionless = defineCli({
      name: "nv",
      commands: { hello: command({ run: () => {} }) },
    });
    expect(versionless.completion("bash")).not.toContain("--version");
  });
});

describe("powershell", () => {
  const powershell = cli.completion("powershell");

  it("registers a native argument completer", () => {
    expect(powershell).toContain("Register-ArgumentCompleter -Native -CommandName 'demo'");
  });

  it("walks into a subcommand", () => {
    expect(powershell).toContain("' tag' { $path = 'tag' }");
    expect(powershell).toContain("'tag add' { $path = 'tag add' }");
  });

  it("offers root commands and options", () => {
    expect(powershell).toContain("'' { $candidates = @('hello', 'tag', 'help', '--help', '--version') }");
  });

  it("offers value choices for an option", () => {
    expect(powershell).toContain("'hello --mode' { $candidates = @('dev', 'prod') }");
  });

  it("skips an option value while walking the command path", () => {
    expect(powershell).toContain("$skipValue = $false");
    expect(powershell).toContain("if ($skipValue) { $skipValue = $false; continue }");
    // `hello --mode <value>`: the mode option takes the next word as its value.
    expect(powershell).toContain("$word -cin @('--mode')");
  });

  it("matches a bundled short value option with a regex", () => {
    const withShort = defineCli({
      name: "demo",
      commands: {
        serve: command({ args: { port: arg.number({ short: "p" }) }, run: () => {} }),
      },
    }).completion("powershell");
    expect(withShort).toContain("$word -cin @('--port','-p')");
    expect(withShort).toContain("$word -cmatch '^-[A-Za-z0-9]*[p]$'");
  });
});

describe("hidden arguments", () => {
  const withHidden = defineCli({
    name: "demo",
    commands: {
      go: command({
        args: { visible: arg.boolean(), secret: arg.boolean({ hidden: true }) },
        run: () => {},
      }),
    },
  });

  it("are not offered as completion candidates", () => {
    const script = withHidden.completion("bash");
    expect(script).toContain("--visible");
    expect(script).not.toContain("--secret");
  });
});
