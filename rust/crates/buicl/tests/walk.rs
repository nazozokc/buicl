//! The token walk: default-command fallbacks, passthrough collection,
//! option-shape errors, and the `help <command>` routing shortcut.

use buicl::arg;
use buicl::testing::run_command;
use buicl::{define_cli, CliConfig, Command};

fn run(cli: &buicl::Cli, args: &[&str]) -> (i32, String, String) {
    let argv: Vec<String> = args.iter().map(|s| s.to_string()).collect();
    let result = run_command(cli, &argv);
    (result.code, result.stdout, result.stderr)
}

/// Root with children and a default command; `serve` takes `--port`/`-p`
/// plus a repeated positional, and `--verbose`/`-v` is global.
fn with_default() -> buicl::Cli {
    define_cli(
        CliConfig::new("demo")
            .global("verbose", arg::count().short('v'))
            .global("force", arg::boolean())
            .default_command("serve")
            .command(
                "serve",
                Command::new()
                    .arg("port", arg::number().short('p').default(8080.0))
                    .arg("file", arg::positional().multiple(true))
                    .run(|ctx| {
                        ctx.io.stdout(&format!(
                            "port={} file={} pos={} verbose={}\n",
                            ctx.values.get_f64("port").unwrap_or(-1.0),
                            ctx.values
                                .get_string_list("file")
                                .unwrap_or_default()
                                .join(","),
                            ctx.positionals.join(","),
                            ctx.values.get_count("verbose").unwrap_or(0),
                        ));
                        Ok(0)
                    }),
            ),
    )
    .unwrap()
}

#[test]
fn unknown_tokens_fall_back_to_the_default_command() {
    let cli = with_default();

    // An unknown positional descends into the default, then re-walks.
    let (code, out, err) = run(&cli, &["blah"]);
    assert_eq!(code, 0, "{err}");
    assert!(out.starts_with("port=8080 file=blah"), "{out}");

    // Long and short options of the default are reachable from the root.
    let (code, out, err) = run(&cli, &["--port", "9000"]);
    assert_eq!(code, 0, "{err}");
    assert!(out.starts_with("port=9000"), "{out}");
    let (code, out, err) = run(&cli, &["-p", "9001"]);
    assert_eq!(code, 0, "{err}");
    assert!(out.starts_with("port=9001"), "{out}");

    // A bundle whose later short is unknown retries from the default,
    // dropping the occurrences collected at the root along the way.
    let (code, out, err) = run(&cli, &["-vp", "9002"]);
    assert_eq!(code, 0, "{err}");
    assert!(out.starts_with("port=9002"), "{out}");
    assert!(out.contains("verbose=1"), "{out}");

    // A value-like unknown short is a positional, not an option.
    let (code, out, err) = run(&cli, &["-33.86"]);
    assert_eq!(code, 0, "{err}");
    assert!(out.contains("file=-33.86"), "{out}");

    // A bare invocation dispatches to the default command.
    let (code, out, err) = run(&cli, &[]);
    assert_eq!(code, 0, "{err}");
    assert!(out.starts_with("port=8080 file= pos="), "{out}");
}

#[test]
fn option_shape_errors_are_reported() {
    let cli = with_default();

    // An unknown short at the root, with no default to fall back to.
    let plain =
        define_cli(CliConfig::new("demo").command("serve", Command::new().run(|_ctx| Ok(0))))
            .unwrap();
    let (code, _out, err) = run(&plain, &["-z"]);
    assert_eq!(code, 2);
    assert!(err.contains("unknown option '-z'"), "{err}");

    // An option that expects a value, long and short.
    let (code, _out, err) = run(&cli, &["serve", "--port"]);
    assert_eq!(code, 2);
    assert!(err.contains("option '--port' needs a value"), "{err}");
    let (code, _out, err) = run(&cli, &["serve", "-p"]);
    assert_eq!(code, 2);
    assert!(err.contains("option '-p' needs a value"), "{err}");

    // A switch given a value, long and negated.
    let (code, _out, err) = run(&cli, &["--force=true"]);
    assert_eq!(code, 2);
    assert!(err.contains("does not take a value"), "{err}");
    let (code, _out, err) = run(&cli, &["--no-force=true"]);
    assert_eq!(code, 2);
    assert!(err.contains("does not take a value"), "{err}");

    // A `--no-` prefix over a non-boolean option is unknown, and so is a
    // `--no-` name that never existed.
    let (code, _out, err) = run(&cli, &["serve", "--no-mode"]);
    assert_eq!(code, 2);
    assert!(err.contains("--no-mode"), "{err}");
    let (code, _out, err) = run(&cli, &["serve", "--no-ghost"]);
    assert_eq!(code, 2);
    assert!(err.contains("--no-ghost"), "{err}");
}

#[test]
fn parent_options_apply_inside_subcommands() {
    let cli = define_cli(CliConfig::new("demo").command(
        "outer",
        Command::new().arg("mode", arg::string()).command(
            "inner",
            Command::new().run(|ctx| {
                ctx.io.stdout(&format!(
                    "mode={}\n",
                    ctx.values.get_str("mode").unwrap_or("?")
                ));
                Ok(0)
            }),
        ),
    ))
    .unwrap();

    // A child inherits the parent's own arguments (the TS `childInherited`
    // model), so an option given before the subcommand still applies there.
    let (code, out, err) = run(&cli, &["outer", "--mode", "x", "inner"]);
    assert_eq!(code, 0, "{err}");
    assert_eq!(out, "mode=x\n");
}

#[test]
fn passthrough_keeps_unknown_tokens_whole() {
    let cli = define_cli(
        CliConfig::new("demo")
            .global("verbose", arg::count().short('v'))
            .command(
                "pass",
                Command::new().passthrough(true).run(|ctx| {
                    ctx.io.stdout(&format!(
                        "passthrough={} pos={}\n",
                        ctx.passthrough.join(" "),
                        ctx.positionals.join(","),
                    ));
                    Ok(0)
                }),
            ),
    )
    .unwrap();

    // An unknown long, with its value following as a positional.
    let (code, out, err) = run(&cli, &["pass", "--unknown", "5"]);
    assert_eq!(code, 0, "{err}");
    assert!(out.contains("passthrough=--unknown"), "{out}");
    assert!(out.contains("pos=5"), "{out}");

    // An unknown short bundle.
    let (code, out, err) = run(&cli, &["pass", "-z"]);
    assert_eq!(code, 0, "{err}");
    assert!(out.contains("passthrough=-z"), "{out}");

    // A bundle whose first short is known but later one is not: the whole
    // raw token goes to passthrough, and the collected flag is dropped.
    let (code, out, err) = run(&cli, &["pass", "-vx"]);
    assert_eq!(code, 0, "{err}");
    assert!(out.contains("passthrough=-vx"), "{out}");
}

#[test]
fn help_routing_stops_at_flags_and_terminator() {
    let cli = define_cli(
        CliConfig::new("demo").command(
            "outer",
            Command::new().description("Outer group").command(
                "inner",
                Command::new()
                    .description("Inner command")
                    .run(|_ctx| Ok(0)),
            ),
        ),
    )
    .unwrap();

    // `help <command>` routes on a group; a flag after the target ends
    // the path collection instead of joining it.
    let (code, out, err) = run(&cli, &["outer", "help", "inner", "--force"]);
    assert_eq!(code, 0, "{err}");
    assert!(out.contains("Inner command"), "{out}");
    assert!(!out.contains("Outer group"), "{out}");
}
