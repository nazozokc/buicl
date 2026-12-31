//! Definition-time validation: every rejection `define_cli` performs, with
//! the message text the TypeScript `defineCli` throws.

use buicl::{arg, define_cli, CliConfig, Command};

fn def_err(config: CliConfig) -> String {
    define_cli(config)
        .err()
        .expect("definition must fail")
        .message()
        .to_string()
}

#[test]
fn argument_names_and_short_flags_are_checked() {
    assert!(def_err(
        CliConfig::new("demo").command("c", Command::new().arg("Bad-Name", arg::string()))
    )
    .contains("must be ASCII camelCase"));

    assert!(def_err(
        CliConfig::new("demo").command("c", Command::new().arg("version", arg::string()))
    )
    .contains("'version' is reserved by the toolkit"));

    assert!(def_err(
        CliConfig::new("demo").command("c", Command::new().arg("bang", arg::string().short('!')))
    )
    .contains("must be a single alphanumeric character"));

    assert!(def_err(
        CliConfig::new("demo").command("c", Command::new().arg("help2", arg::string().short('h')))
    )
    .contains("'-h' is reserved by the toolkit"));

    assert!(def_err(
        CliConfig::new("demo").command("c", Command::new().arg("ver2", arg::string().short('V')))
    )
    .contains("'-V' is reserved by the toolkit"));
}

#[test]
fn long_spellings_must_not_collide() {
    // Two keys that kebab-case to the same flag spelling.
    assert!(def_err(
        CliConfig::new("demo").command(
            "c",
            Command::new()
                .arg("dryRun", arg::boolean())
                .arg("dryRun", arg::boolean())
        )
    )
    .contains("collides with another option spelled '--dry-run'"));

    assert!(def_err(
        CliConfig::new("demo").command(
            "c",
            Command::new()
                .arg("maxDepth", arg::number())
                .arg("maxDepth", arg::number())
        )
    )
    .contains("collides with another option spelled '--max-depth'"));
}

#[test]
fn string_constraints_reject_impossible_defaults() {
    assert!(def_err(
        CliConfig::new("demo").command("c", Command::new().arg("mode", arg::string().choices(&[])))
    )
    .contains("has an empty choices list"));

    assert!(def_err(CliConfig::new("demo").command(
        "c",
        Command::new().arg("mode", arg::string().choices(&["a", "b"]).default("c"))
    ))
    .contains("default 'c' of 'mode' is not one of its choices"));

    assert!(def_err(
        CliConfig::new("demo")
            .command("c", Command::new().arg("code", arg::string().min(5).max(2)))
    )
    .contains("has min 5 above max 2"));

    assert!(def_err(CliConfig::new("demo").command(
        "c",
        Command::new().arg("code", arg::string().min(5).default("ab"))
    ))
    .contains("default 'ab' of 'code' is shorter than min 5"));

    assert!(def_err(CliConfig::new("demo").command(
        "c",
        Command::new().arg("code", arg::string().max(2).default("abcd"))
    ))
    .contains("default 'abcd' of 'code' is longer than max 2"));

    assert!(def_err(
        CliConfig::new("demo").command(
            "c",
            Command::new().arg(
                "code",
                arg::string()
                    .pattern("lowercase", |s: &str| s.chars().all(|c| !c.is_uppercase()))
                    .default("ABC")
            )
        )
    )
    .contains("default 'ABC' of 'code' does not match its pattern"));
}

#[test]
fn positional_constraints_mirror_the_string_checks() {
    assert!(def_err(
        CliConfig::new("demo").command(
            "c",
            Command::new()
                .arg("files", arg::positional().multiple(true))
                .arg("more", arg::positional().multiple(true))
        )
    )
    .contains("cannot follow a repeated positional"));

    assert!(def_err(CliConfig::new("demo").command(
        "c",
        Command::new().arg("files", arg::positional().multiple(true).default("x"))
    ))
    .contains("repeated positional '<files>' cannot have a default"));

    assert!(def_err(CliConfig::new("demo").command(
        "c",
        Command::new().arg("mode", arg::positional().choices(&[]))
    ))
    .contains("positional '<mode>' has an empty choices list"));

    assert!(def_err(CliConfig::new("demo").command(
        "c",
        Command::new().arg("mode", arg::positional().choices(&["a"]).default("b"))
    ))
    .contains("default 'b' of '<mode>' is not one of its choices"));

    assert!(def_err(CliConfig::new("demo").command(
        "c",
        Command::new().arg("code", arg::positional().min(5).max(2))
    ))
    .contains("positional '<code>' has min 5 above max 2"));

    assert!(def_err(CliConfig::new("demo").command(
        "c",
        Command::new().arg("code", arg::positional().min(5).default("ab"))
    ))
    .contains("default 'ab' of '<code>' is shorter than min 5"));

    assert!(def_err(CliConfig::new("demo").command(
        "c",
        Command::new().arg("code", arg::positional().max(2).default("abcd"))
    ))
    .contains("default 'abcd' of '<code>' is longer than max 2"));
}

#[test]
fn number_count_and_env_specs_are_checked() {
    assert!(def_err(CliConfig::new("demo").command(
        "c",
        Command::new().arg("port", arg::number().min(10.0).max(1.0))
    ))
    .contains("has min 10 above max 1"));

    assert!(def_err(CliConfig::new("demo").command(
        "c",
        Command::new().arg("port", arg::number().min(5.0).default(1.0))
    ))
    .contains("default 1 of 'port' is below min 5"));

    assert!(def_err(CliConfig::new("demo").command(
        "c",
        Command::new().arg("port", arg::number().max(5.0).default(9.0))
    ))
    .contains("default 9 of 'port' is above max 5"));

    assert!(def_err(
        CliConfig::new("demo")
            .command("c", Command::new().arg("retries", arg::count().default(-1)))
    )
    .contains("must be a non-negative integer"));

    assert!(def_err(
        CliConfig::new("demo").command("c", Command::new().arg("port", arg::number().env("1BAD")))
    )
    .contains("invalid environment variable name '1BAD'"));

    // A well-formed name is accepted.
    define_cli(
        CliConfig::new("demo").command(
            "c",
            Command::new()
                .arg("port", arg::number().env("_PORT_1"))
                .run(|_| Ok(0)),
        ),
    )
    .expect("valid env name must be accepted");
}

#[test]
fn negation_must_not_shadow_another_option() {
    assert!(def_err(
        CliConfig::new("demo").command(
            "c",
            Command::new()
                .arg("force", arg::boolean())
                .arg("noForce", arg::boolean())
        )
    )
    .contains("'force' implies '--no-force', which is already taken"));
}

#[test]
fn globals_and_command_options_must_not_collide() {
    assert!(def_err(
        CliConfig::new("demo")
            .global("mode", arg::string())
            .command("c", Command::new().arg("mode", arg::string()))
    )
    .contains("is declared as both"));

    assert!(def_err(
        CliConfig::new("demo")
            .global("alpha", arg::string().short('x'))
            .command("c", Command::new().arg("beta", arg::string().short('x')))
    )
    .contains("short option '-x' is used by both"));

    // The negation of a global must not be taken by a command option either.
    assert!(def_err(
        CliConfig::new("demo")
            .global("force", arg::boolean())
            .command("c", Command::new().arg("noForce", arg::boolean()))
    )
    .contains("collides with"));
}

#[test]
fn command_and_alias_names_are_checked() {
    assert!(
        def_err(CliConfig::new("demo").command("Bad_Name", Command::new()))
            .contains("must be lower kebab-case")
    );

    assert!(
        def_err(CliConfig::new("demo").command("add", Command::new().alias("add")))
            .contains("repeats the name of 'add'")
    );

    assert!(
        def_err(CliConfig::new("demo").command("add", Command::new().aliases(&["x", "x"])))
            .contains("listed more than once")
    );

    assert!(
        def_err(CliConfig::new("demo").command("add", Command::new().alias("UPPER")))
            .contains("must be lower kebab-case")
    );

    assert!(def_err(
        CliConfig::new("demo").command("add", Command::new().command("BadChild", Command::new()))
    )
    .contains("must be lower kebab-case"));

    // An alias may not steal a sibling's canonical name.
    assert!(def_err(
        CliConfig::new("demo")
            .command("add", Command::new().alias("rm"))
            .command("rm", Command::new())
    )
    .contains("is used by"));
}

#[test]
fn subcommands_and_positionals_are_mutually_exclusive() {
    assert!(def_err(
        CliConfig::new("demo").command(
            "c",
            Command::new()
                .arg("files", arg::positional())
                .command("sub", Command::new())
        )
    )
    .contains("cannot declare positional arguments"));
}
