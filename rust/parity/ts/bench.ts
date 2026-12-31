// Micro-benchmark (TypeScript side). Mirrors
// `rust/crates/buicl/examples/bench.rs`; `rust/scripts/bench.sh` runs both and
// prints a comparison table.

import { arg, command, defineCli } from "../../../packages/core/src/index.ts";

const cli = defineCli({
  name: "bench",
  version: "1.0.0",
  description: "Benchmark CLI",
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

const argv = ["serve", "-p", "8080", "--mode=prod", "-vvv", "a.txt", "b.txt"];
const iters = Number(process.argv[2] ?? 10_000);

const noop = (): void => {};
const io = { stdout: noop, stderr: noop, color: false };

async function bench(label: string, count: number, f: () => unknown): Promise<void> {
  for (let i = 0; i < Math.floor(count / 10); i++) await f();
  const start = process.hrtime.bigint();
  for (let i = 0; i < count; i++) await f();
  const ns = Number(process.hrtime.bigint() - start) / count;
  console.log(`${label}: ${count} iterations, ${ns.toFixed(0)} ns/op`);
}

await bench("run", iters, () => cli.run(argv, { io }));
await bench("help", iters, () => cli.help(["serve"]));
