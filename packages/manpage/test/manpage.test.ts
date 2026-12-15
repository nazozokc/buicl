import type { Args, Cli, CliConfig } from "@buicl/core";
import { arg, command } from "@buicl/core";
import { createCli } from "@buicl/core/internal";
import { describe, expect, it } from "vitest";
import { renderManpage } from "../src/manpage.ts";

const defineCli = <const G extends Args = Args>(
  config: CliConfig<G>,
): Cli & Required<Pick<Cli, "manpage">> =>
  createCli(config, { manpage: renderManpage }) as Cli & Required<Pick<Cli, "manpage">>;

const cli = defineCli({
  name: "demo",
  version: "1.0.0",
  description: "demo cli",
  globals: { json: arg.boolean({ description: "print raw JSON" }) },
  commands: {
    hello: command({
      description: "say hello",
      aliases: ["hi"],
      args: {
        name: arg.positional({ description: "who to greet" }),
        mode: arg.oneOf(["dev", "prod"], { default: "dev", description: "runtime mode" }),
        loud: arg.boolean({ short: "l", description: "shout" }),
        remote: arg.custom({ parse: (raw) => new URL(raw), placeholder: "url" }),
        port: arg.number({ env: "PORT", description: "port to listen on" }),
        old: arg.string({ deprecated: "use mode", description: "old mode" }),
      },
      examples: [["demo hello world", "greet the world"]],
      run: () => {},
    }),
    nested: command({
      description: "a group",
      commands: {
        deep: command({
          description: "go deep",
          args: { file: arg.positional({ required: false, description: "input file" }) },
          run: () => {},
        }),
      },
    }),
    secret: command({ description: "hidden work", hidden: true, run: () => {} }),
    legacy: command({ description: "old command", deprecated: true, run: () => {} }),
    escape: command({
      description: ".keep\\this - and that",
      run: () => {},
    }),
  },
  examples: [["demo --help", "show this help"]],
  footer: ["Docs: https://example.com"],
});

describe("manpage", () => {
  const page = cli.manpage({
    date: "2026-12-13",
    files: [["~/.config/demo/config.json", "user configuration"]],
  });

  it("renders the header", () => {
    expect(page).toContain('.TH "DEMO" "1" "2026-12-13" "demo 1.0.0" "demo"');
  });

  it("uses an empty date by default so output stays deterministic", () => {
    expect(cli.manpage()).toContain('.TH "DEMO" "1" "" "demo 1.0.0" "demo"');
  });

  it("has the standard sections", () => {
    for (const section of [
      ".SH NAME",
      ".SH SYNOPSIS",
      ".SH DESCRIPTION",
      ".SH COMMANDS",
      ".SH OPTIONS",
      ".SH EXIT STATUS",
      ".SH SEE ALSO",
    ]) {
      expect(page).toContain(section);
    }
  });

  it("renders the name and description", () => {
    expect(page).toContain("demo \\- demo cli");
  });

  it("lists commands, aliases and hidden filtering", () => {
    expect(page).toContain("\\fBhello\\fP (aliases: hi)");
    expect(page).toContain("\\fBnested\\fP");
    expect(page).not.toContain("secret");
  });

  it("documents the help shortcut", () => {
    expect(page).toContain("\\fBhelp\\fP");
    expect(page).toContain("show help for a command");
  });

  it("documents the help shortcut under nested groups too", () => {
    const nestedSection = page.slice(
      page.indexOf('.SS "nested"'),
      page.indexOf('.SS "nested deep"'),
    );
    expect(nestedSection).toContain("\\fBhelp\\fP");
    expect(nestedSection).toContain("show help for a command");
  });

  it("can include hidden commands", () => {
    const full = cli.manpage({ includeHidden: true });
    expect(full).toContain('.SS "secret"');
    expect(full).toContain("hidden work");
  });

  it("renders nested command sections", () => {
    expect(page).toContain('.SS "hello"');
    expect(page).toContain('.SS "nested"');
    expect(page).toContain('.SS "nested deep"');
    expect(page).toContain("SUBCOMMANDS");
  });

  it("lists global options once at the root", () => {
    const occurrences = page.split("\\-\\-json").length - 1;
    expect(occurrences).toBe(1);
    expect(page).toContain("Global options apply to every command.");
  });

  it("renders command options, arguments and examples", () => {
    expect(page).toContain("\\-l, \\-\\-loud");
    expect(page).toContain("\\-\\-mode");
    expect(page).toContain("<name>");
    expect(page).toContain("\\fBdemo hello world\\fP");
    expect(page).toContain("greet the world");
  });

  it("uses a custom option's placeholder", () => {
    expect(page).toContain("\\fI<url>\\fP");
  });

  it("documents the negatable form of a boolean", () => {
    expect(page).toContain("[\\-\\-no\\-loud]");
  });

  it("marks deprecated options and commands", () => {
    expect(page).toContain("old mode (deprecated)");
    expect(page).toContain("old command (deprecated)");
  });

  it("collects environment bindings once", () => {
    expect(page).toContain(".SH ENVIRONMENT");
    expect(page).toContain("\\fBPORT\\fP");
    expect(page).toContain("port to listen on (hello \\-\\-port)");
    expect(page.match(/\\fBPORT\\fP/gu)).toHaveLength(1);
  });

  it("renders the files section", () => {
    expect(page).toContain(".SH FILES");
    expect(page).toContain("\\fB~/.config/demo/config.json\\fP");
    expect(page).toContain("user configuration");
  });

  it("renders root examples before the command sections", () => {
    const at = page.indexOf(".PP\n\\fBEXAMPLES\\fP");
    expect(at).toBeGreaterThan(page.indexOf(".SH OPTIONS"));
    expect(at).toBeLessThan(page.indexOf('.SS "hello"'));
    expect(page).toContain("\\fBdemo \\-\\-help\\fP");
    expect(page).toContain("show this help");
  });

  it("marks optional positionals in the synopsis", () => {
    expect(page).toContain("[\\fI<file>\\fP]");
  });

  it("escapes roff control characters and hyphens", () => {
    expect(page).toContain("\\&.keep\\ethis \\- and that");
  });

  it("renders the footer under SEE ALSO", () => {
    expect(page).toContain(".SH SEE ALSO");
    expect(page).toContain("Docs: https://example.com");
  });

  it("honours header overrides", () => {
    const custom = cli.manpage({ section: 5, date: "today", source: "src", manual: "manual" });
    expect(custom).toContain('.TH "DEMO" "5" "today" "src" "manual"');
  });

  it("flattens line breaks in header fields", () => {
    const injected = cli.manpage({ date: 'x"\n.SH EVIL', source: 'a"\n.TH FAKE' });
    expect(injected).not.toMatch(/^\.SH EVIL/mu);
    expect(injected).not.toMatch(/^\.TH FAKE/mu);
    expect(injected).toContain('.TH "DEMO" "1" "x\\(dq .SH EVIL" "a\\(dq .TH FAKE" "demo"');
  });

  it("does not advertise commands when every command is hidden", () => {
    const hiddenOnly = defineCli({
      name: "hidden-only",
      commands: { secret: command({ hidden: true, run: () => {} }) },
    });
    const hiddenPage = hiddenOnly.manpage();
    expect(hiddenPage).toContain("\\fBhidden\\-only\\fP [\\fIoptions\\fP]");
    expect(hiddenPage).not.toContain("[\\fIcommand\\fP]");
    expect(hiddenPage).not.toContain(".SH COMMANDS");
  });

  it("matches the golden output", () => {
    expect(page).toMatchSnapshot();
  });

  it("rejects an invalid section", () => {
    expect(() => cli.manpage({ section: 0 })).toThrow(RangeError);
    expect(() => cli.manpage({ section: 1.5 })).toThrow(RangeError);
  });

  it("omits the version when there is none", () => {
    const versionless = defineCli({
      name: "nv",
      commands: { hello: command({ run: () => {} }) },
    });
    expect(versionless.manpage()).not.toContain("version");
  });
});
