//! Minimal CLI for measuring binary size under each feature set.
//! The "Binary size" table in `docs/rust/guide/features.md` is built from
//! this probe; it deliberately uses only the core API so it compiles with
//! `--no-default-features` too.

use buicl::{arg, define_cli, CliConfig, Command};

fn main() {
    let cli = define_cli(
        CliConfig::new("minsize")
            .description("Binary size probe")
            .command(
                "hello",
                Command::new()
                    .description("Greet someone")
                    .arg("name", arg::positional().required(true))
                    .run(|ctx| {
                        ctx.io.stdout(&format!(
                            "hello {}\n",
                            ctx.values.get_str("name").unwrap_or_default()
                        ));
                        Ok(0)
                    }),
            ),
    )
    .expect("minsize defines");
    std::process::exit(cli.run_process());
}
