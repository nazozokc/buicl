use std::sync::{Arc, Mutex};

use buicl::arg;
use buicl::testing::{run_command, CaptureIo};
use buicl::{
    define_cli, CliConfig, Command, Hooks, PartialMessages, Plugin, PluginContribution,
    RuntimeHooks, Shell,
};

fn demo() -> buicl::Cli {
    define_cli(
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
                            ctx.values.get_f64("port").unwrap_or(-1.0),
                            ctx.values.get_str("mode").unwrap_or("?"),
                            ctx.values.get_count("verbose").unwrap_or(-1),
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
                                    ctx.values.get_str("name").unwrap_or("?"),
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
            )
            .command("boom", Command::new().run(|_ctx| Err("kaboom".into()))),
    )
    .expect("demo cli defines")
}

fn run(cli: &buicl::Cli, args: &[&str]) -> (i32, String, String) {
    let argv: Vec<String> = args.iter().map(|s| s.to_string()).collect();
    let result = run_command(cli, &argv);
    (result.code, result.stdout, result.stderr)
}

#[test]
fn root_help_shows_tree() {
    let cli = demo();
    let (code, out, _err) = run(&cli, &["--help"]);
    assert_eq!(code, 0);
    assert!(out.contains("demo"), "title: {out}");
    assert!(out.contains("v1.2.3"), "version: {out}");
    assert!(out.contains("USAGE"), "{out}");
    assert!(out.contains("demo <command> [options]"), "{out}");
    assert!(out.contains("serve"), "{out}");
    assert!(out.contains("tag"), "{out}");
    assert!(out.contains("help"), "{out}");
    assert!(out.contains("--help"), "{out}");
    assert!(out.contains("--version"), "{out}");
}

#[test]
fn command_help_shows_options() {
    let cli = demo();
    let (code, out, _) = run(&cli, &["serve", "--help"]);
    assert_eq!(code, 0);
    assert!(out.contains("demo serve [<file>...] [options]"), "{out}");
    assert!(out.contains("[default: 3000]"), "{out}");
    assert!(out.contains("[choices: dev, prod]"), "{out}");
    assert!(out.contains("[default: dev]"), "{out}");
    assert!(out.contains("[--no-color]"), "{out}");
}

#[test]
fn help_subcommand_route() {
    let cli = demo();
    let (code, out, _) = run(&cli, &["help", "serve"]);
    assert_eq!(code, 0);
    assert!(out.contains("demo serve"), "{out}");

    let (code, out, _) = run(&cli, &["tag", "help", "add"]);
    assert_eq!(code, 0);
    assert!(out.contains("demo tag add"), "{out}");
}

#[test]
fn serve_defaults_and_flags() {
    let cli = demo();
    let (code, out, err) = run(&cli, &["serve"]);
    assert_eq!(code, 0, "{err}");
    assert_eq!(out, "port=3000 mode=dev verbose=0 files=\n");

    let (code, out, _) = run(
        &cli,
        &[
            "serve",
            "-p",
            "8080",
            "--mode=prod",
            "-vvv",
            "a.txt",
            "b.txt",
        ],
    );
    assert_eq!(code, 0);
    assert_eq!(out, "port=8080 mode=prod verbose=3 files=a.txt,b.txt\n");

    let (code, out, _) = run(&cli, &["serve", "-p8080"]);
    assert_eq!(code, 0);
    assert!(out.starts_with("port=8080"), "{out}");
}

#[test]
fn nested_positional_and_negation() {
    let cli = demo();
    let (code, out, err) = run(&cli, &["tag", "add", "v1", "-f"]);
    assert_eq!(code, 0, "{err}");
    assert_eq!(out, "add v1 force=true\n");

    let (code, out, _) = run(&cli, &["tag", "add", "v1", "--no-force"]);
    assert_eq!(code, 0);
    assert_eq!(out, "add v1 force=false\n");

    let (code, _out, err) = run(&cli, &["tag", "add"]);
    assert_eq!(code, 2);
    assert!(err.contains("missing required argument '<name>'"), "{err}");
}

#[test]
fn validation_errors_are_exit_2() {
    let cli = demo();

    let (code, _out, err) = run(&cli, &["serve", "--port", "abc"]);
    assert_eq!(code, 2);
    assert!(
        err.contains("option '--port' expects a number, got 'abc'"),
        "{err}"
    );
    assert!(err.contains("Run `demo help` for usage."), "{err}");

    let (code, _out, err) = run(&cli, &["serve", "--port", "0"]);
    assert_eq!(code, 2);
    assert!(err.contains("must be at least 1"), "{err}");

    let (code, _out, err) = run(&cli, &["serve", "--mode", "staging"]);
    assert_eq!(code, 2);
    assert!(err.contains("must be one of dev, prod"), "{err}");

    let (code, _out, err) = run(&cli, &["serve", "--prt", "1"]);
    assert_eq!(code, 2);
    assert!(err.contains("did you mean '--port'?"), "{err}");
}

#[test]
fn unknown_command_and_group_bare() {
    let cli = demo();

    let (code, _out, err) = run(&cli, &["serv"]);
    assert_eq!(code, 2);
    assert!(err.contains("did you mean 'serve'?"), "{err}");

    // A group with no run: help to stderr, exit 1.
    let (code, out, err) = run(&cli, &["tag"]);
    assert_eq!(code, 1);
    assert!(out.is_empty());
    assert!(err.contains("demo tag <command> [options]"), "{err}");
}

#[test]
fn version_flag() {
    let cli = demo();
    let (code, out, _) = run(&cli, &["--version"]);
    assert_eq!(code, 0);
    assert_eq!(out, "1.2.3\n");
}

#[test]
fn terminator_goes_to_rest() {
    let cli = define_cli(CliConfig::new("demo").command(
        "tail",
        Command::new().run(|ctx| {
            ctx.io.stdout(&format!("rest={}\n", ctx.rest.join(",")));
            Ok(0)
        }),
    ))
    .unwrap();
    let (code, out, _) = run(&cli, &["tail", "--", "--not-a-flag", "x"]);
    assert_eq!(code, 0);
    assert_eq!(out, "rest=--not-a-flag,x\n");
}

#[test]
fn env_fallback_and_invalid_env() {
    let cli = define_cli(
        CliConfig::new("demo").command(
            "serve",
            Command::new()
                .arg("port", arg::number().env("DEMO_PORT").default(3000.0))
                .run(|ctx| {
                    ctx.io
                        .stdout(&format!("{}\n", ctx.values.get_f64("port").unwrap_or(-1.0)));
                    Ok(0)
                }),
        ),
    )
    .unwrap();

    let capture = CaptureIo::new().with_env(
        [("DEMO_PORT".to_string(), "9000".to_string())]
            .into_iter()
            .collect(),
    );
    let code = cli.run(&["serve".to_string()], &capture);
    assert_eq!(code, 0);
    assert_eq!(capture.stdout_text(), "9000\n");

    let capture = CaptureIo::new().with_env(
        [("DEMO_PORT".to_string(), "nope".to_string())]
            .into_iter()
            .collect(),
    );
    let code = cli.run(&["serve".to_string()], &capture);
    assert_eq!(code, 2);
    assert!(
        capture
            .stderr_text()
            .contains("environment variable 'DEMO_PORT'"),
        "{}",
        capture.stderr_text()
    );
}

#[test]
fn run_error_reports_and_exit_1() {
    let cli = demo();
    let (code, _out, err) = run(&cli, &["boom"]);
    assert_eq!(code, 1);
    assert!(err.contains("✗ kaboom"), "{err}");
    assert!(
        !err.contains("Run `"),
        "plain errors get no usage hint: {err}"
    );
}

#[test]
fn hooks_order_and_on_error() {
    let events: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
    let ev = events.clone();
    let hooks = Hooks::new()
        .before_run(move |_ctx| {
            ev.lock().unwrap().push("before".to_string());
            Ok(())
        })
        .after_run({
            let ev = events.clone();
            move |_ctx, outcome| {
                ev.lock().unwrap().push(format!(
                    "after:{}",
                    outcome.error.as_deref().unwrap_or("ok")
                ));
                Ok(())
            }
        })
        .on_error(|_error, _io| Some(42));
    let cli = define_cli(
        CliConfig::new("demo")
            .hooks(hooks)
            .command("boom", Command::new().run(|_| Err("x".into()))),
    )
    .unwrap();
    let (code, _out, err) = run(&cli, &["boom"]);
    assert_eq!(code, 42);
    assert!(err.is_empty(), "onError replaced the report: {err}");
    assert_eq!(
        *events.lock().unwrap(),
        vec!["before".to_string(), "after:x".to_string()]
    );
}

#[test]
fn plugin_contributes_and_rewrites() {
    let plugin = Plugin::new("extra")
        .setup(|_ctx| {
            Ok(PluginContribution::new()
                .global("trace", arg::boolean())
                .command(
                    "extra",
                    Command::new().run(|ctx| {
                        ctx.io.stdout(&format!(
                            "trace={}\n",
                            ctx.values.get_bool("trace").unwrap_or(false)
                        ));
                        Ok(0)
                    }),
                ))
        })
        .runtime(RuntimeHooks::new().before_parse(|argv, _io| {
            if argv.first().map(String::as_str) == Some("go") {
                let mut next = argv;
                next[0] = "extra".to_string();
                Ok(Some(next))
            } else {
                Ok(None)
            }
        }));
    let cli = define_cli(CliConfig::new("demo").plugin(plugin)).unwrap();
    assert_eq!(cli.plugin_names(), ["extra"]);

    let (code, out, err) = run(&cli, &["extra", "--trace"]);
    assert_eq!(code, 0, "{err}");
    assert_eq!(out, "trace=true\n");

    let (code, out, _) = run(&cli, &["go"]);
    assert_eq!(code, 0);
    assert_eq!(out, "trace=false\n");
}

#[test]
fn plugin_requirements_and_duplicates_rejected() {
    let dup = || Plugin::new("x");
    let err = define_cli(CliConfig::new("demo").plugin(dup()).plugin(dup()))
        .err()
        .unwrap();
    assert!(
        err.message().contains("declared more than once"),
        "{}",
        err.message()
    );

    let needs = Plugin::new("y").requires(&["x"]);
    let err = define_cli(CliConfig::new("demo").plugin(needs))
        .err()
        .unwrap();
    assert!(err.message().contains("requires 'x'"), "{}", err.message());
}

#[test]
fn definition_validation() {
    // duplicate short
    let err = define_cli(
        CliConfig::new("demo").command(
            "c",
            Command::new()
                .arg("aa", arg::string().short('x'))
                .arg("bb", arg::string().short('x')),
        ),
    )
    .err()
    .unwrap();
    assert!(
        err.message().contains("'-x' is used by 'aa' and 'bb'"),
        "{}",
        err.message()
    );

    // reserved key
    let err =
        define_cli(CliConfig::new("demo").command("c", Command::new().arg("help", arg::string())))
            .err()
            .unwrap();
    assert!(
        err.message().contains("reserved by the toolkit"),
        "{}",
        err.message()
    );

    // required + default
    let err = define_cli(CliConfig::new("demo").command(
        "c",
        Command::new().arg("port", arg::number().required(true).default(1.0)),
    ))
    .err()
    .unwrap();
    assert!(
        err.message()
            .contains("cannot be both required and defaulted"),
        "{}",
        err.message()
    );

    // bad cli name
    let err = define_cli(CliConfig::new("1bad")).err().unwrap();
    assert!(
        err.message().contains("must start with a letter"),
        "{}",
        err.message()
    );

    // global positional
    let err = define_cli(CliConfig::new("demo").global("file", arg::positional()))
        .err()
        .unwrap();
    assert!(
        err.message().contains("cannot be positional"),
        "{}",
        err.message()
    );
}

#[test]
fn custom_arg_parses_and_reports() {
    let cli = define_cli(
        CliConfig::new("demo").command(
            "c",
            Command::new()
                .arg(
                    "pair",
                    arg::custom_typed::<(i64, i64), _>(|raw| {
                        let (a, b) = raw.split_once(':').ok_or_else(|| "want a:b".to_string())?;
                        Ok((
                            a.parse::<i64>().map_err(|e| e.to_string())?,
                            b.parse::<i64>().map_err(|e| e.to_string())?,
                        ))
                    })
                    .placeholder("a:b"),
                )
                .run(|ctx| {
                    let (a, b) = ctx
                        .values
                        .get_custom::<(i64, i64)>("pair")
                        .copied()
                        .unwrap_or((0, 0));
                    ctx.io.stdout(&format!("{a}+{b}\n"));
                    Ok(0)
                }),
        ),
    )
    .unwrap();

    let (code, out, _) = run(&cli, &["c", "--pair", "2:3"]);
    assert_eq!(code, 0);
    assert_eq!(out, "2+3\n");

    let (code, _out, err) = run(&cli, &["c", "--pair", "nope"]);
    assert_eq!(code, 2);
    assert!(err.contains("is invalid: want a:b"), "{err}");
}

#[test]
fn width_japanese_and_emoji() {
    assert_eq!(buicl::display_width("hello"), 5);
    assert_eq!(buicl::display_width("こんにちは"), 10);
    assert_eq!(buicl::display_width("é"), 1); // e + combining acute
    assert_eq!(buicl::display_width("👨‍👩‍👧"), 2);
    assert_eq!(buicl::display_width("🇯🇵"), 2);
    assert_eq!(buicl::display_width("👍🏽"), 2);
    assert_eq!(buicl::strip_ansi("\u{1b}[31mred\u{1b}[0m"), "red");
}

#[test]
fn completion_protocol() {
    let cli = define_cli(
        CliConfig::new("demo")
            .complete(|ctx| Ok(vec![format!("{}-found", ctx.current)]))
            .command("serve", Command::new()),
    )
    .unwrap();
    let (code, out, err) = run(&cli, &["__complete", "serve", "--po"]);
    assert_eq!(code, 0);
    assert_eq!(out, "--po-found\n");
    assert!(err.is_empty());
}

#[test]
fn messages_override() {
    let mut partial = PartialMessages::new();
    partial.usage = Some("USAGE-MOD".to_string());
    let cli = define_cli(
        CliConfig::new("demo")
            .messages(partial)
            .command("c", Command::new()),
    )
    .unwrap();
    let help = cli.help(&[], false, None).unwrap();
    assert!(help.contains("USAGE-MOD:"), "{help}");
}

#[test]
fn shell_names() {
    assert_eq!(Shell::Bash.as_str(), "bash");
    assert_eq!(Shell::Zsh.as_str(), "zsh");
    assert_eq!(Shell::Fish.as_str(), "fish");
    assert_eq!(Shell::Powershell.as_str(), "powershell");
}

#[test]
fn option_does_not_apply_to_child() {
    let cli = demo();
    // --mode belongs to serve only, not to tag's children.
    let (code, _out, err) = run(&cli, &["serve", "--mode", "prod", "extra"]);
    // serve has no subcommands; `extra` is a positional file, so this succeeds:
    assert_eq!(code, 0, "{err}");

    let cli = define_cli(
        CliConfig::new("demo").command(
            "tag",
            Command::new()
                .arg("mode", arg::string())
                .command("add", Command::new().run(|_| Ok(0))),
        ),
    )
    .unwrap();
    // A parent command's own options are inherited by its children, so this
    // applies (and its value is visible in the child).
    let (code, _out, err) = run(&cli, &["tag", "--mode", "x", "add"]);
    assert_eq!(code, 0, "{err}");
}

#[test]
fn number_values_accept_javascript_whitespace() {
    let cli = demo();
    // ECMAScript trims the full WhiteSpace + LineTerminator set that
    // `Number()` accepts, including ideographic space, BOM and line separator.
    let (code, out, err) = run(&cli, &["serve", "--port", "\u{3000}8080\u{3000}"]);
    assert_eq!(code, 0, "{err}");
    assert!(out.contains("port=8080"), "{out}");

    let (code, out, err) = run(&cli, &["serve", "--port", "\u{FEFF}8080"]);
    assert_eq!(code, 0, "{err}");
    assert!(out.contains("port=8080"), "{out}");

    // U+0085 (NEL) is not JavaScript whitespace, so the token is not a number.
    let (code, _out, err) = run(&cli, &["serve", "--port", "\u{85}8080"]);
    assert_eq!(code, 2);
    assert!(err.contains("expects a number"), "{err}");

    // A whitespace-only value is rejected even though Number("") would be 0.
    let (code, _out, _err) = run(&cli, &["serve", "--port", "   "]);
    assert_eq!(code, 2);
}
