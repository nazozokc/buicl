//! Plugin behaviour beyond the core smoke tests: typed settings, the
//! composed hook pipeline, completion chaining, and the compiled-tree
//! projection validators and manpage renderers receive.

use std::any::Any;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use buicl::arg;
use buicl::cli::CliExtensions;
use buicl::testing::run_command;
use buicl::{
    compose_completion, create_cli, define_cli, define_plugin, CliConfig, Command,
    CompletionContext, CompletionProvider, Deprecated, Hooks, ManpageOptions, PartialMessages,
    Plugin, PluginCliInfo, PluginContribution, RuntimeHooks, UsageError, Value,
};

fn run(cli: &buicl::Cli, args: &[&str]) -> (i32, String, String) {
    let argv: Vec<String> = args.iter().map(|s| s.to_string()).collect();
    let result = run_command(cli, &argv);
    (result.code, result.stdout, result.stderr)
}

/// The typed payload a plugin reads back through `setup_typed`.
#[derive(Debug, PartialEq)]
struct Section {
    level: u32,
}

#[test]
fn typed_settings_reach_setup_and_downcast() {
    let plugin = Plugin::new("logger").setup_typed::<Section, _>(|ctx, settings| {
        // The projected declaration is visible alongside the settings.
        assert_eq!(ctx.cli_name, "demo");
        assert_eq!(ctx.version.as_deref(), Some("1.0.0"));
        assert_eq!(ctx.description.as_deref(), Some("Demo"));
        assert_eq!(ctx.default_command.as_deref(), Some("go"));
        assert!(ctx.footer.iter().any(|f| f == "Root footer."));
        assert!(ctx.examples.iter().any(|(i, _)| i == "demo go"));
        assert!(ctx.globals.iter().any(|(k, _)| k == "verbose"));
        // Downcast of the right type succeeds, wrong types are `None`.
        assert_eq!(settings.map(|s| s.level), Some(7));
        assert!(ctx.settings::<Section>().is_some());
        assert!(ctx.settings::<u8>().is_none());
        assert!(ctx.settings_any().is_some());
        Ok(PluginContribution::new())
    });

    let mut plugin_settings: HashMap<String, Arc<dyn Any + Send + Sync>> = HashMap::new();
    plugin_settings.insert("logger".to_string(), Arc::new(Section { level: 7 }));

    let cli = create_cli(
        CliConfig::new("demo")
            .version("1.0.0")
            .description("Demo")
            .footer(&["Root footer."])
            .example("demo go", "Run it")
            .global("verbose", arg::count())
            .default_command("go")
            .command("go", Command::new().run(|_ctx| Ok(0)))
            .plugin(plugin),
        CliExtensions {
            plugin_settings,
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(cli.plugin_names(), ["logger"]);

    // A plugin with no settings section sees `None`, not a panic.
    let cli = define_cli(CliConfig::new("demo").plugin(
        Plugin::new("bare").setup_typed::<Section, _>(|_ctx, settings| {
            assert!(settings.is_none());
            Ok(PluginContribution::new())
        }),
    ))
    .unwrap();
    assert_eq!(cli.plugin_names(), ["bare"]);
}

#[test]
fn setup_failures_and_global_collisions_are_rejected() {
    // A setup error is wrapped with the plugin's name.
    let err = define_cli(
        CliConfig::new("demo").plugin(Plugin::new("bad").setup(|_ctx| Err("boom".to_string()))),
    )
    .err()
    .unwrap();
    assert!(
        err.message().contains("plugin 'bad': boom"),
        "{}",
        err.message()
    );

    // A contribution may not repeat the declaration's own global.
    let err = define_cli(
        CliConfig::new("demo")
            .global("trace", arg::boolean())
            .plugin(
                Plugin::new("p1")
                    .setup(|_ctx| Ok(PluginContribution::new().global("trace", arg::boolean()))),
            ),
    )
    .err()
    .unwrap();
    assert!(
        err.message()
            .contains("global option 'trace' is already declared"),
        "{}",
        err.message()
    );

    // Nor an earlier plugin's contribution.
    let err = define_cli(
        CliConfig::new("demo")
            .plugin(
                Plugin::new("p1")
                    .setup(|_ctx| Ok(PluginContribution::new().global("trace", arg::boolean()))),
            )
            .plugin(
                Plugin::new("p2")
                    .setup(|_ctx| Ok(PluginContribution::new().global("trace", arg::boolean()))),
            ),
    )
    .err()
    .unwrap();
    assert!(err.message().contains("plugin 'p2'"), "{}", err.message());
}

#[test]
fn completion_providers_chain_dedupe_and_skip_failures() {
    // Direct: order kept, duplicates removed, a failing provider skipped.
    let first: CompletionProvider =
        Arc::new(|_c| Ok(vec!["alpha".to_string(), "beta".to_string()]));
    let broken: CompletionProvider = Arc::new(|_c| Err("nope".into()));
    let second: CompletionProvider =
        Arc::new(|_c| Ok(vec!["beta".to_string(), "gamma".to_string()]));
    let composed = compose_completion(vec![first, broken, second]);
    let got = composed(&CompletionContext {
        words: vec![],
        current: String::new(),
        path: vec![],
    });
    assert_eq!(got.unwrap(), ["alpha", "beta", "gamma"]);

    // Two live sources reach the `__complete` protocol as one list.
    let cli = define_cli(
        CliConfig::new("demo")
            .complete(|_c| Ok(vec!["own".to_string()]))
            .command("go", Command::new().run(|_ctx| Ok(0)))
            .plugin(Plugin::new("p").setup(|_ctx| {
                let mut contribution = PluginContribution::new();
                contribution.complete = Some(Arc::new(|_c: &CompletionContext| {
                    Ok(vec!["own".to_string(), "plug".to_string()])
                }));
                Ok(contribution)
            })),
    )
    .unwrap();
    let (code, out, err) = run(&cli, &["__complete", ""]);
    assert_eq!(code, 0, "{err}");
    // The declaration's own provider runs first, the plugin appends.
    assert_eq!(out, "own\nplug\n");
}

#[test]
fn lifecycle_hooks_compose_across_the_app_and_plugins() {
    let order: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));

    // p1: a plugin-level runtime hook plus one from its contribution.
    let plugin1 = {
        let before_order = order.clone();
        Plugin::new("p1")
            .runtime(RuntimeHooks {
                before_run: Some(Arc::new(move |_ctx| {
                    before_order.lock().unwrap().push("before:p1".to_string());
                    Ok(())
                })),
                ..Default::default()
            })
            .setup({
                let order = order.clone();
                move |_ctx| {
                    let order = order.clone();
                    let mut contribution = PluginContribution::new();
                    contribution.runtime = Some(RuntimeHooks {
                        after_run: Some(Arc::new(move |_ctx, _outcome| {
                            order
                                .lock()
                                .unwrap()
                                .push("after:p1-contribution".to_string());
                            Ok(())
                        })),
                        ..Default::default()
                    });
                    Ok(contribution)
                }
            })
    };
    let plugin2 = {
        let order = order.clone();
        Plugin::new("p2").runtime(RuntimeHooks {
            after_run: Some(Arc::new(move |_ctx, _outcome| {
                order.lock().unwrap().push("after:p2".to_string());
                Ok(())
            })),
            ..Default::default()
        })
    };

    let cli = define_cli(
        CliConfig::new("demo")
            .hooks(Hooks::new().before_run({
                let order = order.clone();
                move |_ctx| {
                    order.lock().unwrap().push("before:app".to_string());
                    Ok(())
                }
            }))
            .command(
                "go",
                Command::new().run({
                    let order = order.clone();
                    move |_ctx| {
                        order.lock().unwrap().push("run".to_string());
                        Ok(0)
                    }
                }),
            )
            .plugin(plugin1)
            .plugin(plugin2),
    )
    .unwrap();

    let (code, _out, err) = run(&cli, &["go"]);
    assert_eq!(code, 0, "{err}");
    // before: app first, then plugins in declaration order.
    // after: plugins in reverse declaration order; no app afterRun here.
    assert_eq!(
        *order.lock().unwrap(),
        [
            "before:app",
            "before:p1",
            "run",
            "after:p2",
            "after:p1-contribution"
        ]
    );
}

#[test]
fn on_error_chain_prefers_the_app_then_plugins_then_default() {
    // 1. The app's code wins; the plugin hook never runs.
    let calls: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
    let cli = {
        let calls = calls.clone();
        define_cli(
            CliConfig::new("demo")
                .hooks(Hooks::new().on_error(|_error, _io| Some(7)))
                .command(
                    "boom",
                    Command::new().run(|_ctx| Err(Box::new(UsageError::new("kaboom")))),
                )
                .plugin(Plugin::new("p").runtime(RuntimeHooks {
                    on_error: Some(Arc::new(move |_error, _io| {
                        calls.lock().unwrap().push("plugin".to_string());
                        Some(5)
                    })),
                    ..Default::default()
                })),
        )
        .unwrap()
    };
    let (code, _out, err) = run(&cli, &["boom"]);
    assert_eq!(code, 7);
    assert!(err.is_empty(), "{err}");
    assert!(calls.lock().unwrap().is_empty());

    // 2. The app declines, so the plugin's code replaces the default report.
    let calls: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
    let cli = {
        let calls = calls.clone();
        define_cli(
            CliConfig::new("demo")
                .hooks(Hooks::new().on_error(|_error, _io| None))
                .command(
                    "boom",
                    Command::new().run(|_ctx| Err(Box::new(UsageError::new("kaboom")))),
                )
                .plugin(Plugin::new("p").runtime(RuntimeHooks {
                    on_error: Some(Arc::new(move |_error, _io| {
                        calls.lock().unwrap().push("plugin".to_string());
                        Some(5)
                    })),
                    ..Default::default()
                })),
        )
        .unwrap()
    };
    let (code, _out, err) = run(&cli, &["boom"]);
    assert_eq!(code, 5);
    assert!(err.is_empty(), "{err}");
    assert_eq!(*calls.lock().unwrap(), ["plugin"]);

    // 3. Everyone declines: the default report runs.
    let cli = define_cli(
        CliConfig::new("demo")
            .hooks(Hooks::new().on_error(|_error, _io| None))
            .command(
                "boom",
                Command::new().run(|_ctx| Err(Box::new(UsageError::new("kaboom")))),
            )
            .plugin(Plugin::new("p").runtime(RuntimeHooks {
                on_error: Some(Arc::new(|_error, _io| None)),
                ..Default::default()
            })),
    )
    .unwrap();
    let (code, _out, err) = run(&cli, &["boom"]);
    assert_eq!(code, 2);
    assert!(err.contains("kaboom"), "{err}");
}

#[test]
fn after_run_errors_are_reported_in_hook_order() {
    // Runtimes run in reverse, so a plugin's error is met before the app's.
    let cli = define_cli(
        CliConfig::new("demo")
            .hooks(
                Hooks::new()
                    .after_run(|_ctx, _outcome| Err(Box::new(UsageError::new("app after failed")))),
            )
            .command("go", Command::new().run(|_ctx| Ok(0)))
            .plugin(Plugin::new("p").runtime(RuntimeHooks {
                after_run: Some(Arc::new(|_ctx, _outcome| {
                    Err(Box::new(UsageError::new("plugin after failed")))
                })),
                ..Default::default()
            })),
    )
    .unwrap();
    let (code, _out, err) = run(&cli, &["go"]);
    assert_eq!(code, 2);
    assert!(err.contains("plugin after failed"), "{err}");
    assert!(!err.contains("app after failed"), "{err}");

    // With no plugin in the way the app's own error is what gets reported.
    let cli = define_cli(
        CliConfig::new("demo")
            .hooks(
                Hooks::new()
                    .after_run(|_ctx, _outcome| Err(Box::new(UsageError::new("app after failed")))),
            )
            .command("go", Command::new().run(|_ctx| Ok(0))),
    )
    .unwrap();
    let (code, _out, err) = run(&cli, &["go"]);
    assert_eq!(code, 2);
    assert!(err.contains("app after failed"), "{err}");
}

#[test]
fn a_failing_before_run_is_reported() {
    let cli = define_cli(
        CliConfig::new("demo")
            .hooks(Hooks::new().before_run(|_ctx| Err(Box::new(UsageError::new("before failed")))))
            .command("go", Command::new().run(|_ctx| Ok(0))),
    )
    .unwrap();
    let (code, _out, err) = run(&cli, &["go"]);
    assert_eq!(code, 2);
    assert!(err.contains("before failed"), "{err}");
}

#[test]
fn after_parse_rewrites_values_and_before_parse_fails() {
    // afterParse replaces a value before the run function sees it.
    let cli = define_cli(
        CliConfig::new("demo")
            .command(
                "go",
                Command::new()
                    .arg("mode", arg::one_of(&["a", "b"]).default("a"))
                    .run(|ctx| {
                        ctx.io.stdout(ctx.values.get_str("mode").unwrap_or("?"));
                        Ok(0)
                    }),
            )
            .plugin(
                define_plugin("rewriter").runtime(RuntimeHooks::new().after_parse(
                    |invocation, _io| {
                        let mut next = invocation.clone();
                        next.values.insert("mode", Value::string("forced"));
                        Ok(Some(next))
                    },
                )),
            ),
    )
    .unwrap();
    let (code, out, err) = run(&cli, &["go"]);
    assert_eq!(code, 0, "{err}");
    assert_eq!(out, "forced");

    // A beforeParse failure is reported like any usage error...
    let cli =
        define_cli(
            CliConfig::new("demo")
                .command("go", Command::new().run(|_ctx| Ok(0)))
                .plugin(Plugin::new("strict").runtime(
                    RuntimeHooks::new().before_parse(|_argv, _io| {
                        Err(Box::new(UsageError::new("rewrite failed")))
                    }),
                )),
        )
        .unwrap();
    let (code, _out, err) = run(&cli, &["go"]);
    assert_eq!(code, 2);
    assert!(err.contains("rewrite failed"), "{err}");

    // ...but the completion protocol must never fail the shell.
    let (code, _out, _err) = run(&cli, &["__complete", ""]);
    assert_eq!(code, 0);
}

#[test]
fn validators_inspect_the_compiled_tree() {
    let cli = define_cli(
        CliConfig::new("demo")
            .version("9.9.9")
            .description("Demo CLI")
            .footer(&["Root footer."])
            .example("demo go", "Run it")
            .default_command("go")
            .global("verbose", arg::count())
            .command(
                "go",
                Command::new()
                    .alias("g")
                    .description("Run it")
                    .example("demo go --force", "Force")
                    .arg("port", arg::number().default(8080.0))
                    .run(|_ctx| Ok(0)),
            )
            .command(
                "second",
                Command::new().hidden(true).deprecated_with_reason("old"),
            )
            .plugin(Plugin::new("p").setup(|_ctx| {
                let mut contribution = PluginContribution::new();
                contribution.footer.push("Plugin footer.".to_string());
                contribution
                    .globals
                    .push(("trace".to_string(), arg::boolean().into()));
                contribution.validate = Some(Arc::new(|info: &PluginCliInfo| {
                    assert_eq!(info.name, "demo");
                    assert_eq!(info.version.as_deref(), Some("9.9.9"));
                    assert_eq!(info.description.as_deref(), Some("Demo CLI"));
                    assert_eq!(info.default_command.as_deref(), Some("go"));
                    // Footer and examples carry both sources.
                    assert!(info.footer.iter().any(|f| f == "Root footer."));
                    assert!(info.footer.iter().any(|f| f == "Plugin footer."));
                    assert!(info.examples.iter().any(|(i, _)| i == "demo go"));
                    assert!(info.globals.iter().any(|(k, _)| k == "verbose"));
                    assert!(info.globals.iter().any(|(k, _)| k == "trace"));

                    // Root first: it has no run function of its own.
                    let root = &info.commands[0];
                    assert!(root.path.is_empty());
                    assert!(!root.has_run);
                    assert!(root.deprecated.is_none());

                    let go = info
                        .commands
                        .iter()
                        .find(|c| c.path == ["go"])
                        .expect("go must be projected");
                    assert!(go.has_run);
                    assert_eq!(go.aliases, ["g"]);
                    assert!(!go.hidden);
                    assert!(go.deprecated.is_none());
                    assert!(go.examples.iter().any(|(i, _)| i == "demo go --force"));
                    assert!(go.args.iter().any(|(k, _)| k == "port"));

                    let second = info
                        .commands
                        .iter()
                        .find(|c| c.path == ["second"])
                        .expect("second must be projected");
                    assert!(second.hidden);
                    assert!(matches!(second.deprecated, Some(Deprecated::Reason(_))));
                    Ok(())
                }));
                Ok(contribution)
            })),
    )
    .unwrap();
    // The validator passed; the CLI is usable.
    let (code, _out, err) = run(&cli, &["go"]);
    assert_eq!(code, 0, "{err}");

    // A validator error is wrapped with the plugin's name.
    let err = define_cli(
        CliConfig::new("demo").plugin(Plugin::new("strict").setup(|_ctx| {
            let mut contribution = PluginContribution::new();
            contribution.validate = Some(Arc::new(|_info| Err("no good".to_string())));
            Ok(contribution)
        })),
    )
    .err()
    .unwrap();
    assert!(
        err.message().contains("plugin 'strict': no good"),
        "{}",
        err.message()
    );
}

#[test]
fn the_last_plugin_manpage_renderer_wins() {
    let first = Plugin::new("m1").setup(|_ctx| {
        let mut contribution = PluginContribution::new();
        contribution.manpage = Some(Arc::new(|_info, _options| "FIRST".to_string()));
        Ok(contribution)
    });
    let second = Plugin::new("m2").setup(|_ctx| {
        let mut contribution = PluginContribution::new();
        contribution.manpage = Some(Arc::new(|info, _options| format!("SECOND {}", info.name)));
        Ok(contribution)
    });
    let cli = define_cli(CliConfig::new("demo").plugin(first).plugin(second)).unwrap();
    assert_eq!(
        cli.manpage(&ManpageOptions::default()).unwrap().as_deref(),
        Some("SECOND demo")
    );
}

#[test]
fn later_plugins_replace_earlier_commands_of_the_same_name() {
    let cli = define_cli(
        CliConfig::new("demo")
            .plugin(Plugin::new("p1").setup(|_ctx| {
                Ok(PluginContribution::new().command(
                    "dup",
                    Command::new().run(|ctx| {
                        ctx.io.stdout("first\n");
                        Ok(0)
                    }),
                ))
            }))
            .plugin(Plugin::new("p2").setup(|_ctx| {
                Ok(PluginContribution::new().command(
                    "dup",
                    Command::new().run(|ctx| {
                        ctx.io.stdout("second\n");
                        Ok(0)
                    }),
                ))
            })),
    )
    .unwrap();
    let (code, out, err) = run(&cli, &["dup"]);
    assert_eq!(code, 0, "{err}");
    assert_eq!(out, "second\n");
}

#[test]
fn plugin_messages_and_footer_join_the_declaration() {
    let cli = define_cli(
        CliConfig::new("demo")
            .footer(&["Root line."])
            .command("go", Command::new().run(|_ctx| Ok(0)))
            .plugin(Plugin::new("p").setup(|_ctx| {
                let mut contribution = PluginContribution::new();
                contribution.footer.push("Plugin line.".to_string());
                contribution.messages = Some(PartialMessages {
                    usage: Some("INVOCATION".to_string()),
                    ..Default::default()
                });
                Ok(contribution)
            })),
    )
    .unwrap();
    let help = cli.help(&[], false, None).unwrap();
    assert!(help.contains("INVOCATION:"), "{help}");
    assert!(help.contains("Root line."), "{help}");
    assert!(help.contains("Plugin line."), "{help}");
}
