// Parity demo CLI (TypeScript side). Mirrors
// `rust/crates/buicl/examples/parity.rs` declaration for declaration so
// `rust/scripts/parity.sh` can diff run/help/error output between the two
// implementations. Declaration order matters: help columns follow it.

import { arg, command, defineCli } from "../../../packages/full/src/index.ts";
import { columns, logger, spinner, table } from "../../../packages/render/src/index.ts";

const cli = defineCli({
  name: "demo",
  version: "1.2.3",
  description: "Demo CLI",
  globals: {
    verbose: arg.count({ short: "v" }),
    color: arg.boolean(),
  },
  commands: {
    serve: command({
      description: "Start the server",
      args: {
        port: arg.number({ short: "p", default: 3000, min: 1, max: 65535 }),
        mode: arg.oneOf(["dev", "prod"], { default: "dev" }),
        file: arg.positional({ multiple: true }),
      },
      async run(ctx) {
        ctx.io.stdout(
          `port=${ctx.values.port} mode=${ctx.values.mode} verbose=${ctx.values.verbose} files=${(ctx.values.file as string[]).join(",")}\n`,
        );
      },
    }),
    "gen-shell": command({
      hidden: true,
      args: { shell: arg.positional() },
      async run(ctx) {
        const shell = ctx.values.shell as "bash" | "zsh" | "fish" | "powershell";
        ctx.io.stdout(ctx.completion?.(shell) ?? "<none>\n");
      },
    }),
    "render-demo": command({
      hidden: true,
      async run(ctx) {
        ctx.io.stdout(
          table({
            head: ["Name", "Val"],
            rows: [
              ["a", "1"],
              ["bb", "22"],
            ],
            align: ["left", "right"],
          }) + "\n",
        );
        ctx.io.stdout(columns(["a", "bb", "ccc"], { width: 10 }) + "\n");
        ctx.io.stdout(columns(["a", "bb", "ccc", "dd"], { width: 10, direction: "column" }) + "\n");
        const log = logger(ctx.io, { scope: "mod" });
        log.info("hello");
        log.warn("careful");
        log.child("sub").error("bad");
        const spin = spinner(ctx.io);
        spin.start("working");
        spin.stop("done");
        spin.succeed("ok");
      },
    }),
    tag: command({
      description: "Manage tags",
      commands: {
        add: command({
          description: "Add a tag",
          args: { name: arg.positional(), force: arg.boolean({ short: "f" }) },
          async run(ctx) {
            ctx.io.stdout(`add ${ctx.values.name} force=${ctx.values.force}\n`);
          },
        }),
        list: command({
          description: "List tags",
          async run(ctx) {
            ctx.io.stdout("list\n");
          },
        }),
      },
    }),
  },
});

const argv = process.argv.slice(2);
process.exitCode = await cli.run(argv, {
  io: {
    stdout: (t: string) => {
      process.stdout.write(t);
    },
    stderr: (t: string) => {
      process.stderr.write(t);
    },
    env: process.env,
    isTTY: false,
    color: false,
  },
});
