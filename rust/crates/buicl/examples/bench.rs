//! Micro-benchmark: parse+run and help rendering throughput.
//! Mirrors `rust/parity/ts/bench.ts`; `rust/scripts/bench.sh` runs both and
//! prints a comparison table. Zero dependencies: `std::time::Instant` only.

use std::collections::HashMap;
use std::hint::black_box;
use std::time::Instant;

use buicl::{arg, define_cli, CliConfig, Command, Io};

/// An IO that discards every write: output cost must not dominate the loop.
struct NullIo {
    env: HashMap<String, String>,
}

impl Io for NullIo {
    fn stdout(&self, _text: &str) {}
    fn stderr(&self, _text: &str) {}
    fn env(&self) -> &HashMap<String, String> {
        &self.env
    }
    fn is_tty(&self) -> bool {
        false
    }
    fn color(&self) -> bool {
        false
    }
    fn columns(&self) -> Option<u16> {
        None
    }
}

fn bench(label: &str, iters: u32, mut f: impl FnMut()) {
    // Warm up the JIT-less steady state: caches and branch predictors.
    for _ in 0..iters / 10 {
        f();
    }
    let start = Instant::now();
    for _ in 0..iters {
        f();
    }
    let ns = start.elapsed().as_nanos() as f64 / f64::from(iters);
    println!("{label}: {iters} iterations, {ns:.0} ns/op");
}

fn main() {
    let cli = define_cli(
        CliConfig::new("bench")
            .version("1.0.0")
            .description("Benchmark CLI")
            .global("verbose", arg::count().short('v'))
            .global("color", arg::boolean())
            .command(
                "serve",
                Command::new()
                    .description("Start the server")
                    .arg(
                        "port",
                        arg::number()
                            .short('p')
                            .default(3000.0)
                            .min(1.0)
                            .max(65535.0),
                    )
                    .arg("mode", arg::one_of(&["dev", "prod"]).default("dev"))
                    .arg("file", arg::positional().multiple(true))
                    .run(|ctx| {
                        ctx.io.stdout(&format!(
                            "port={} mode={} verbose={} files={}\n",
                            ctx.values.get_f64("port").unwrap_or_default(),
                            ctx.values.get_str("mode").unwrap_or_default(),
                            ctx.values.get_count("verbose").unwrap_or(0),
                            ctx.values
                                .get_string_list("file")
                                .unwrap_or_default()
                                .join(","),
                        ));
                        Ok(0)
                    }),
            )
            .command(
                "tag",
                Command::new()
                    .description("Manage tags")
                    .command(
                        "add",
                        Command::new()
                            .description("Add a tag")
                            .arg("name", arg::positional())
                            .arg("force", arg::boolean().short('f'))
                            .run(|ctx| {
                                ctx.io.stdout(&format!(
                                    "add {} force={}\n",
                                    ctx.values.get_str("name").unwrap_or_default(),
                                    ctx.values.get_bool("force").unwrap_or(false),
                                ));
                                Ok(0)
                            }),
                    )
                    .command(
                        "list",
                        Command::new().description("List tags").run(|ctx| {
                            ctx.io.stdout("list\n");
                            Ok(0)
                        }),
                    ),
            ),
    )
    .expect("bench cli defines");

    let io = NullIo {
        env: HashMap::new(),
    };
    let argv: Vec<String> = [
        "serve",
        "-p",
        "8080",
        "--mode=prod",
        "-vvv",
        "a.txt",
        "b.txt",
    ]
    .iter()
    .map(|s| s.to_string())
    .collect();
    let help_path = vec!["serve".to_string()];

    let iters: u32 = std::env::args()
        .nth(1)
        .and_then(|s| s.parse().ok())
        .unwrap_or(10_000);

    bench("run", iters, || {
        black_box(cli.run(&argv, &io));
    });
    bench("help", iters, || {
        let _ = black_box(cli.help(&help_path, false, None));
    });
}
