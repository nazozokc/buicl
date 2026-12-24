//! Parity demo CLI (Rust side). Mirrors `rust/parity/ts/main.ts` declaration
//! for declaration so `rust/scripts/parity.sh` can diff outputs.

#[cfg(all(feature = "completion", feature = "manpage", feature = "render"))]
use std::process::ExitCode;

#[cfg(all(feature = "completion", feature = "manpage", feature = "render"))]
use buicl::{arg, define_cli, CliConfig, Command};

#[cfg(all(feature = "completion", feature = "manpage", feature = "render"))]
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
                "gen-shell",
                Command::new()
                    .hidden(true)
                    .arg("shell", arg::positional())
                    .run(|ctx| {
                        let name = ctx.values.get_str("shell").unwrap_or_default();
                        let shell = match name {
                            "bash" => Some(buicl::Shell::Bash),
                            "zsh" => Some(buicl::Shell::Zsh),
                            "fish" => Some(buicl::Shell::Fish),
                            "powershell" => Some(buicl::Shell::Powershell),
                            _ => None,
                        };
                        let Some(shell) = shell else {
                            return Err(Box::new(buicl::UsageError::new(format!(
                                "unsupported shell '{name}' (expected bash, zsh, fish, powershell)"
                            ))));
                        };
                        match &ctx.completion {
                            Some(render) => {
                                ctx.io.stdout(&render(shell));
                                Ok(0)
                            }
                            None => {
                                ctx.io.stdout("<none>\n");
                                Ok(0)
                            }
                        }
                    }),
            )
            .command(
                "render-demo",
                Command::new().hidden(true).run(|ctx| {
                    use buicl::render::{Align, Direction, LoggerOptions, TableOptions};
                    ctx.io.stdout(&format!(
                        "{}\n",
                        buicl::render::table(
                            &TableOptions::new(vec![
                                vec!["a".into(), "1".into()],
                                vec!["bb".into(), "22".into()],
                            ])
                            .head(vec!["Name".into(), "Val".into()])
                            .align(vec![Align::Left, Align::Right]),
                        )
                    ));
                    ctx.io.stdout(&format!(
                        "{}\n",
                        buicl::render::columns(
                            &["a", "bb", "ccc"],
                            &buicl::render::ColumnsOptions::new().width(10),
                        )
                    ));
                    ctx.io.stdout(&format!(
                        "{}\n",
                        buicl::render::columns(
                            &["a", "bb", "ccc", "dd"],
                            &buicl::render::ColumnsOptions::new()
                                .width(10)
                                .direction(Direction::Column),
                        )
                    ));
                    let log = buicl::render::logger(ctx.io, LoggerOptions::new().scope("mod"));
                    log.info("hello");
                    log.warn("careful");
                    log.child("sub").error("bad");
                    let cap = std::sync::Arc::new(buicl::testing::CaptureIo::new());
                    let spin = buicl::render::spinner(
                        cap.clone() as std::sync::Arc<dyn buicl::Io>,
                        Default::default(),
                    );
                    spin.start("working");
                    spin.stop(Some("done"));
                    spin.succeed(Some("ok"));
                    ctx.io.stdout(&cap.stdout_text());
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

#[cfg(not(all(feature = "completion", feature = "manpage", feature = "render")))]
fn main() {}
