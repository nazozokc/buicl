#![cfg(feature = "completion")]

use buicl::testing::run_command;
use buicl::{arg, define_cli, CliConfig, Command, Shell};

#[test]
fn scripts_render_for_every_shell() {
    let cli = define_cli(CliConfig::new("demo").command(
        "serve",
        Command::new().arg("mode", arg::one_of(&["dev", "prod"])),
    ))
    .unwrap();

    let bash = cli.completion(Shell::Bash).expect("bash wired");
    assert!(bash.contains("# bash completion for demo"), "{bash}");
    assert!(bash.contains("complete -F _demo demo"), "{bash}");
    assert!(bash.contains("\"serve:--mode\")"), "{bash}");

    let zsh = cli.completion(Shell::Zsh).expect("zsh wired");
    assert!(zsh.starts_with("#compdef demo"), "{zsh}");

    let fish = cli.completion(Shell::Fish).expect("fish wired");
    assert!(
        fish.contains("complete -c demo -n '__fish_use_subcommand' -a 'serve'"),
        "{fish}"
    );

    let ps = cli.completion(Shell::Powershell).expect("powershell wired");
    assert!(ps.contains("Register-ArgumentCompleter"), "{ps}");
}

#[test]
fn hidden_completion_command_prints_script() {
    let cli = define_cli(CliConfig::new("demo").command("serve", Command::new())).unwrap();
    let argv: Vec<String> = ["completion", "bash"]
        .iter()
        .map(|s| s.to_string())
        .collect();
    let result = run_command(&cli, &argv);
    assert_eq!(result.code, 0, "{}", result.stderr);
    assert!(result.stdout.contains("# bash completion for demo"));
}

#[test]
fn user_completion_command_replaces_builtin() {
    let cli = define_cli(CliConfig::new("demo").command(
        "completion",
        Command::new().run(|ctx| {
            ctx.io.stdout("mine\n");
            Ok(0)
        }),
    ))
    .unwrap();
    let argv: Vec<String> = ["completion"].iter().map(|s| s.to_string()).collect();
    let result = run_command(&cli, &argv);
    assert_eq!(result.code, 0);
    assert_eq!(result.stdout, "mine\n");
}

#[test]
fn supported_shells_match_ts_order() {
    assert_eq!(
        buicl::SUPPORTED_SHELLS
            .iter()
            .map(|s| s.as_str())
            .collect::<Vec<_>>(),
        ["bash", "zsh", "fish", "powershell"]
    );
}
