#![cfg(feature = "manpage")]

use buicl::testing::run_command;
use buicl::{arg, define_cli, CliConfig, Command, ManpageOptions};

fn demo() -> buicl::Cli {
    define_cli(
        CliConfig::new("demo")
            .version("1.2.3")
            .description("Demo CLI")
            .global(
                "verbose",
                arg::count().short('v').description("More output"),
            )
            .global(
                "token",
                arg::string().env("DEMO_TOKEN").description("Auth token"),
            )
            .command(
                "serve",
                Command::new()
                    .description("Start the server")
                    .example("demo serve --port 8080", "Custom port")
                    .arg(
                        "port",
                        arg::number().short('p').default(3000.0).description("Port"),
                    )
                    .arg("file", arg::positional().description("Input file"))
                    .run(|_| Ok(0)),
            ),
    )
    .unwrap()
}

#[test]
fn renders_header_and_sections() {
    let cli = demo();
    let page = cli
        .manpage(&ManpageOptions::default())
        .unwrap()
        .expect("manpage wired");
    assert!(
        page.starts_with(".TH \"DEMO\" \"1\" \"\" \"demo 1.2.3\" \"demo\""),
        "{page}"
    );
    assert!(page.contains(".SH NAME"), "{page}");
    assert!(page.contains("demo \\- Demo CLI"), "{page}");
    assert!(page.contains(".SH SYNOPSIS"), "{page}");
    assert!(page.contains(".SH DESCRIPTION"), "{page}");
    assert!(
        page.contains("Global options apply to every command."),
        "{page}"
    );
    assert!(page.contains(".SH COMMANDS"), "{page}");
    assert!(page.contains(".SH OPTIONS"), "{page}");
    assert!(page.contains("EXAMPLES"), "{page}");
    assert!(page.contains(".SH ENVIRONMENT"), "{page}");
    assert!(page.contains("DEMO_TOKEN"), "{page}");
    assert!(page.contains(".SH EXIT STATUS"), "{page}");
    assert!(page.ends_with("\n"), "trailing newline: {page:?}");
}

#[test]
fn hidden_manpage_command_prints_page() {
    let cli = demo();
    let argv: Vec<String> = ["manpage"].iter().map(|s| s.to_string()).collect();
    let result = run_command(&cli, &argv);
    assert_eq!(result.code, 0, "{}", result.stderr);
    assert!(result.stdout.starts_with(".TH \"DEMO\""));
}

#[test]
fn bad_section_is_an_error() {
    let cli = demo();
    let err = cli
        .manpage(&ManpageOptions {
            section: Some(0),
            ..Default::default()
        })
        .expect_err("section 0 rejected");
    assert_eq!(err, "manpage section must be a positive integer (got 0)");
}

#[test]
fn dash_escaping_in_descriptions() {
    let cli = define_cli(
        CliConfig::new("demo").command(
            "dry",
            Command::new()
                .description("A --dry-run-like flag")
                .run(|_| Ok(0)),
        ),
    )
    .unwrap();
    let page = cli.manpage(&ManpageOptions::default()).unwrap().unwrap();
    assert!(page.contains("A \\-\\-dry\\-run\\-like flag"), "{page}");
}
