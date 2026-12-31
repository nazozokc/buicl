//! Public surfaces the parse pipeline does not reach on its own: the value
//! table, the error taxonomy, the capture IO, and the metadata builders
//! that only show up in help.

use std::collections::HashMap;

use buicl::arg::{Deprecated, Value, Values};
use buicl::errors::{
    exit_code_of, InvalidValueError, UnknownCommandError, UnknownOptionError, UsageError,
};
use buicl::testing::{capture_io, run_command, CaptureIo};
use buicl::{arg, default_messages, define_cli, CliConfig, Command};

#[test]
fn deprecated_reason_is_optional() {
    assert_eq!(Deprecated::Flag.reason(), None);
    assert_eq!(Deprecated::Reason("old".to_string()).reason(), Some("old"));
}

#[test]
fn value_accessors_are_variant_aware() {
    assert_eq!(Value::string("x").as_str(), Some("x"));
    assert_eq!(Value::number(1.5).as_f64(), Some(1.5));
    assert_eq!(Value::bool_(true).as_bool(), Some(true));
    assert_eq!(Value::count(3).as_count(), Some(3));
    // An integral number reads as a count; a fractional one does not.
    assert_eq!(Value::number(3.0).as_count(), Some(3));
    assert_eq!(Value::number(3.5).as_count(), None);
    assert_eq!(
        Value::list(vec![Value::string("a")])
            .as_list()
            .map(|l| l.len()),
        Some(1)
    );

    assert_eq!(Value::string("x").as_f64(), None);
    assert_eq!(Value::string("x").as_bool(), None);
    assert_eq!(Value::string("x").as_count(), None);
    assert_eq!(Value::string("x").as_list(), None);

    let custom = Value::custom(42i64);
    assert_eq!(custom.downcast_ref::<i64>(), Some(&42));
    assert_eq!(custom.downcast_ref::<u8>(), None);
    assert_eq!(Value::string("x").downcast_ref::<i64>(), None);
}

#[test]
fn value_debug_and_equality_follow_the_variant() {
    assert_eq!(format!("{:?}", Value::string("x")), "String(\"x\")");
    assert_eq!(format!("{:?}", Value::number(1.0)), "Number(1.0)");
    assert_eq!(format!("{:?}", Value::bool_(false)), "Bool(false)");
    assert_eq!(format!("{:?}", Value::count(2)), "Count(2)");
    assert_eq!(
        format!("{:?}", Value::list(vec![Value::count(1)])),
        "List([Count(1)])"
    );
    assert_eq!(format!("{:?}", Value::custom(1u8)), "Custom(..)");

    assert_eq!(Value::string("a"), Value::string("a"));
    assert_eq!(Value::number(1.0), Value::number(1.0));
    assert_ne!(Value::string("a"), Value::count(1));
    // NaN never equals itself, matching JS.
    assert_ne!(Value::number(f64::NAN), Value::number(f64::NAN));
}

#[test]
fn values_table_keeps_order_and_routes_getters() {
    let mut values = Values::new();
    assert!(values.is_empty());

    values.insert("port", Value::number(8080.0));
    values.insert("mode", Value::string("prod"));
    values.insert("flag", Value::bool_(true));
    values.insert("retries", Value::count(2));
    values.insert(
        "files",
        Value::list(vec![Value::string("a"), Value::string("b")]),
    );
    values.insert("id", Value::custom(7u32));
    values.insert(
        "pair",
        Value::list(vec![Value::string("a"), Value::number(1.0)]),
    );

    assert_eq!(values.len(), 7);
    assert!(values.has("port"));
    assert!(!values.has("nope"));
    assert_eq!(values.get_str("mode"), Some("prod"));
    assert_eq!(values.get_f64("port"), Some(8080.0));
    assert_eq!(values.get_bool("flag"), Some(true));
    assert_eq!(values.get_count("retries"), Some(2));
    assert_eq!(
        values.get_string_list("files"),
        Some(vec!["a".to_string(), "b".to_string()])
    );
    assert_eq!(values.get_custom::<u32>("id"), Some(&7));
    // A wrong-typed getter is None, not a panic.
    assert_eq!(values.get_str("port"), None);
    // Non-string members are dropped from a string list.
    assert_eq!(values.get_string_list("pair"), Some(vec!["a".to_string()]));

    // Replacing keeps the first-insertion position.
    values.insert("port", Value::number(9090.0));
    assert_eq!(values.get_f64("port"), Some(9090.0));
    assert_eq!(values.len(), 7);
    let keys: Vec<&str> = values.keys().collect();
    assert_eq!(keys.first(), Some(&"port"));

    assert!(values.get_mut("port").is_some());
    let mut names: Vec<&str> = values.iter().map(|(key, _)| key).collect();
    names.dedup();
    assert_eq!(names.len(), values.len());

    assert_eq!(values.remove("mode"), Some(Value::string("prod")));
    assert!(!values.has("mode"));
    assert_eq!(values.len(), 6);
    assert!(values.remove("mode").is_none());

    let collected: Vec<String> = values.into_iter().map(|(key, _)| key).collect();
    assert!(collected.contains(&"port".to_string()));
    assert!(!collected.contains(&"mode".to_string()));
}

#[test]
fn error_types_render_and_map_to_exit_codes() {
    let usage = UsageError::with_hint("bad flag", "try --help");
    assert_eq!(usage.message(), "bad flag");
    assert_eq!(usage.to_string(), "bad flag");
    assert_eq!(usage.hint.as_deref(), Some("try --help"));
    assert_eq!(exit_code_of(&usage), 2);
    assert_eq!(UsageError::new("plain").hint, None);

    let unknown_option = UnknownOptionError::new("--prt", Some("port"), &default_messages());
    assert_eq!(
        unknown_option.message(),
        "unknown option '--prt' — did you mean 'port'?"
    );
    assert_eq!(unknown_option.option, "--prt");
    assert_eq!(unknown_option.to_string(), unknown_option.message());
    assert_eq!(exit_code_of(&unknown_option), 2);
    assert_eq!(
        unknown_option.clone().into_usage().message(),
        unknown_option.message()
    );

    let unknown_command = UnknownCommandError::new("serv", None, &default_messages());
    assert_eq!(unknown_command.message(), "unknown command 'serv'");
    assert_eq!(unknown_command.command, "serv");
    assert_eq!(exit_code_of(&unknown_command), 2);
    assert_eq!(exit_code_of(&unknown_command.clone().into_usage()), 2);

    let invalid = InvalidValueError::new("too small");
    assert_eq!(invalid.message(), "too small");
    assert_eq!(invalid.to_string(), "too small");
    assert_eq!(exit_code_of(&invalid), 2);
    assert_eq!(exit_code_of(&invalid.clone().into_usage()), 2);

    // Anything outside the usage taxonomy is a runtime failure: exit 1.
    let runtime = std::io::Error::other("boom");
    assert_eq!(exit_code_of(&runtime), 1);
}

#[test]
fn capture_io_records_and_reconfigures() {
    let capture = capture_io();
    capture.io().stdout("out");
    capture.io().stderr("err");
    assert_eq!(capture.stdout_text(), "out");
    assert_eq!(capture.stderr_text(), "err");
    capture.reset();
    assert_eq!(capture.stdout_text(), "");
    assert_eq!(capture.stderr_text(), "");

    let mut env = HashMap::new();
    env.insert("LANG".to_string(), "ja".to_string());
    let capture = capture_io()
        .with_env(env)
        .with_is_tty(true)
        .with_color(true)
        .with_columns(120);
    assert_eq!(
        capture.io().env().get("LANG").map(String::as_str),
        Some("ja")
    );
    assert!(capture.io().is_tty());
    assert!(capture.io().color());
    assert_eq!(capture.io().columns(), Some(120));

    let default = CaptureIo::default();
    assert!(!default.io().is_tty());
    assert!(!default.io().color());
    assert_eq!(default.io().columns(), None);
}

#[test]
fn run_command_bundles_streams_and_exit_codes() {
    let cli = define_cli(CliConfig::new("demo").command(
        "c",
        Command::new().run_ok(|ctx| {
            ctx.io.stdout("hi\n");
            0
        }),
    ))
    .unwrap();

    let result = run_command(&cli, &["c".to_string()]);
    assert_eq!(result.code, 0);
    assert_eq!(result.stdout, "hi\n");
    assert_eq!(result.stderr, "");

    let result = run_command(&cli, &["nope".to_string()]);
    assert_eq!(result.code, 2);
    assert!(!result.stderr.is_empty());
}

#[test]
fn metadata_builders_reach_help() {
    let cli = define_cli(
        // `.commands()` replaces the whole table, so it must come first;
        // `.command()` then appends to it.
        CliConfig::new("demo")
            .commands(vec![(
                "d".to_string(),
                Command::new().description("D command"),
            )])
            .version("2.0.0")
            .description("Demo CLI")
            .example("demo serve", "Start the server")
            .footer(&["Copyright line."])
            .default_command("b")
            .globals(vec![("quiet".to_string(), arg::boolean().into())])
            .command(
                "a",
                Command::new().description("Hidden command").hidden(true),
            )
            .command(
                "b",
                Command::new()
                    .description("Visible command")
                    .alias("bee")
                    .example("demo b --force", "Force it")
                    .deprecated_with_reason("use c")
                    .run_ok(|ctx| {
                        ctx.io.stdout("b ran\n");
                        0
                    }),
            )
            .command(
                "c",
                Command::builder()
                    .description("Group command")
                    .commands(vec![("sub".to_string(), Command::new().description("Sub"))])
                    .passthrough(true)
                    .deprecated(),
            ),
    )
    .unwrap();

    assert_eq!(cli.name(), "demo");
    assert_eq!(cli.version(), Some("2.0.0"));
    assert_eq!(cli.description(), Some("Demo CLI"));

    let root = cli.help(&[], false, None).unwrap();
    assert!(root.contains("Start the server"), "{root}");
    assert!(root.contains("Copyright line."), "{root}");
    assert!(root.contains("Visible command"), "{root}");
    assert!(root.contains("D command"), "{root}");
    assert!(!root.contains("Hidden command"), "{root}");

    let b_help = cli.help(&["b".to_string()], false, None).unwrap();
    assert!(b_help.contains("Force it"), "{b_help}");
}
