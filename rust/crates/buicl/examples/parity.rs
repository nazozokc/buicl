//! Parity demo CLI (Rust side). Mirrors `rust/parity/ts/main.ts` declaration
//! for declaration so `rust/scripts/parity.sh` can diff outputs.

use std::process::ExitCode;

use buicl::{arg, define_cli, CliConfig, Command};

fn main() -> ExitCode {
    let cli = define_cli(
        CliConfig::new("demo")
            .version("1.2.3")
            .description("Demo CLI")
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
                            ctx.values
                                .get_f64("port")
                                .map(buicl::util::js_format_number)
                                .unwrap_or_default(),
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
    .expect("parity demo defines");

    let argv: Vec<String> = std::env::args().skip(1).collect();
    // The parity harness captures streams, so colour/TTY must not leak the
    // host terminal into the comparison.
    let io = buicl::testing::CaptureIo::new();
    let code = cli.run(&argv, &io);
    print!("{}", io.stdout_text());
    eprint!("{}", io.stderr_text());
    ExitCode::from(code.clamp(0, 255) as u8)
}
