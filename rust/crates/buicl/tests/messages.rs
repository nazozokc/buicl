//! Both message catalogs, rendered: every template a user can see, the merge
//! a CLI's partial catalog performs, and the plugin overlay helpers.

use buicl::{default_messages, ja_messages, Messages, PartialMessages};

fn choices() -> Vec<String> {
    vec!["dev".to_string(), "prod".to_string()]
}

#[test]
fn english_section_titles_and_hints() {
    let m = default_messages();
    assert_eq!(m.usage, "USAGE");
    assert_eq!(m.commands, "COMMANDS");
    assert_eq!(m.arguments, "ARGUMENTS");
    assert_eq!(m.options, "OPTIONS");
    assert_eq!(m.inherited_options, "INHERITED OPTIONS");
    assert_eq!(m.examples, "EXAMPLES");
    assert_eq!(m.help_command, "show help for a command");
    assert_eq!(
        m.help_hint_text("demo"),
        "Run `demo help <command>` for a command's options."
    );
    assert_eq!(m.usage_hint_text("demo"), "Run `demo help` for usage.");
}

#[test]
fn english_error_templates() {
    let m = default_messages();
    assert_eq!(
        m.unknown_option_text("--prt", None),
        "unknown option '--prt'"
    );
    assert_eq!(
        m.unknown_option_text("--prt", Some("port")),
        "unknown option '--prt' — did you mean 'port'?"
    );
    assert_eq!(
        m.unknown_command_text("serv", None),
        "unknown command 'serv'"
    );
    assert_eq!(
        m.unknown_command_text("serv", Some("serve")),
        "unknown command 'serv' — did you mean 'serve'?"
    );
    assert_eq!((m.missing_option)("port"), "option 'port' is required");
    assert_eq!(
        (m.missing_argument)("name"),
        "missing required argument 'name'"
    );
    assert_eq!(
        (m.option_needs_value)("--port"),
        "option '--port' needs a value"
    );
    assert_eq!(
        (m.option_takes_no_value)("--force"),
        "'--force' does not take a value"
    );
    assert_eq!(
        (m.option_does_not_apply)("--strict", "serve"),
        "option '--strict' does not apply to command 'serve'"
    );
    assert_eq!(
        (m.option_does_not_apply_hint)("serve"),
        "Declare it on 'serve', or move it to the CLI-wide options."
    );
    assert_eq!(
        m.invalid_choice_text("mode", &choices(), "staging"),
        "mode must be one of dev, prod (got 'staging')"
    );
    assert_eq!(
        (m.invalid_number)("port", "abc"),
        "port expects a number, got 'abc'"
    );
    assert_eq!((m.below_min)("port", 1.0), "port must be at least 1");
    assert_eq!((m.above_max)("port", 65535.0), "port must be at most 65535");
    assert_eq!(
        (m.too_short)("name", 3.0),
        "name must be at least 3 characters"
    );
    assert_eq!(
        (m.too_long)("name", 10.0),
        "name must be at most 10 characters"
    );
    assert_eq!(
        (m.pattern_mismatch)("code", "[a-z]+", "ABC"),
        "code does not match [a-z]+ (got 'ABC')"
    );
    assert_eq!(
        (m.custom_invalid)("url", "must be http"),
        "url is invalid: must be http"
    );
    assert_eq!(
        (m.env_invalid)("PORT", "--port", "NaN"),
        "environment variable 'PORT' for '--port' is invalid: NaN"
    );
    assert_eq!(
        (m.deprecated_option)("--old", None),
        "option '--old' is deprecated"
    );
    assert_eq!(
        (m.deprecated_option)("--old", Some("use --new")),
        "option '--old' is deprecated: use --new"
    );
    assert_eq!(
        (m.deprecated_command)("tag", Some("use labels")),
        "command 'tag' is deprecated: use labels"
    );
}

#[test]
fn japanese_catalog_renders_every_visible_template() {
    let m = ja_messages();
    assert_eq!(m.usage, "使い方");
    assert_eq!(m.commands, "コマンド");
    assert_eq!(m.arguments, "引数");
    assert_eq!(m.options, "オプション");
    assert_eq!(m.inherited_options, "継承オプション");
    assert_eq!(m.examples, "例");
    assert_eq!(m.help_command, "コマンドのヘルプを表示");
    assert_eq!(
        m.help_hint_text("demo"),
        "`demo help <command>` で各コマンドのオプションを表示します。"
    );
    assert_eq!(
        m.usage_hint_text("demo"),
        "`demo help` で使い方を表示します。"
    );
    assert_eq!(
        m.unknown_option_text("--prt", Some("port")),
        "不明なオプション '--prt' — 'port' のことですか？"
    );
    assert_eq!(
        m.unknown_command_text("serv", None),
        "不明なコマンド 'serv'"
    );
    assert_eq!((m.missing_option)("port"), "オプション 'port' は必須です");
    assert_eq!(
        (m.missing_argument)("name"),
        "必須の引数 'name' がありません"
    );
    assert_eq!(
        (m.option_needs_value)("--port"),
        "オプション '--port' には値が必要です"
    );
    assert_eq!(
        (m.option_takes_no_value)("--force"),
        "'--force' は値を受け取りません"
    );
    assert_eq!(
        (m.option_does_not_apply)("--strict", "serve"),
        "オプション '--strict' はコマンド 'serve' には適用できません"
    );
    assert_eq!(
        (m.option_does_not_apply_hint)("serve"),
        "'serve' で宣言するか、CLI 全体のオプションに移動してください。"
    );
    assert_eq!(
        m.invalid_choice_text("mode", &choices(), "staging"),
        "mode は dev, prod のいずれかである必要があります（'staging' が指定されました）"
    );
    assert_eq!(
        (m.invalid_number)("port", "abc"),
        "port には数値が必要です（'abc' が指定されました）"
    );
    assert_eq!(
        (m.below_min)("port", 1.0),
        "port は 1 以上である必要があります"
    );
    assert_eq!(
        (m.above_max)("port", 65535.0),
        "port は 65535 以下である必要があります"
    );
    assert_eq!(
        (m.too_short)("name", 3.0),
        "name は 3 文字以上である必要があります"
    );
    assert_eq!(
        (m.too_long)("name", 10.0),
        "name は 10 文字以下である必要があります"
    );
    assert_eq!(
        (m.pattern_mismatch)("code", "[a-z]+", "ABC"),
        "code は [a-z]+ に一致しません（'ABC' が指定されました）"
    );
    assert_eq!(
        (m.custom_invalid)("url", "must be http"),
        "url が不正です: must be http"
    );
    assert_eq!(
        (m.env_invalid)("PORT", "--port", "NaN"),
        "環境変数 'PORT'（'--port'）が不正です: NaN"
    );
    assert_eq!(
        (m.deprecated_option)("--old", Some("use --new")),
        "オプション '--old' は非推奨です: use --new"
    );
    assert_eq!(
        (m.deprecated_command)("tag", None),
        "コマンド 'tag' は非推奨です"
    );
}

#[test]
fn english_and_japanese_constructors_match_the_free_functions() {
    assert_eq!(Messages::english().usage, default_messages().usage);
    assert_eq!(Messages::japanese().usage, ja_messages().usage);
    assert_eq!(
        Messages::english().help_command,
        default_messages().help_command
    );
}

#[test]
fn merged_partial_overrides_only_the_declared_keys() {
    let partial = PartialMessages {
        usage: Some("使い方".to_string()),
        ..PartialMessages::default()
    };
    let merged = default_messages().merged(&partial);
    assert_eq!(merged.usage, "使い方");
    assert_eq!(merged.commands, "COMMANDS");
    assert_eq!(
        merged.unknown_option_text("--x", None),
        "unknown option '--x'"
    );

    // An empty partial is the identity.
    let untouched = default_messages().merged(&PartialMessages::default());
    assert_eq!(untouched.usage, "USAGE");
}

#[test]
fn partial_predicates_and_plugin_overlay() {
    assert!(PartialMessages::new().is_empty());

    let a = PartialMessages {
        usage: Some("A".to_string()),
        ..PartialMessages::default()
    };
    assert!(!a.is_empty());

    let b = PartialMessages {
        usage: Some("B".to_string()),
        commands: Some("C".to_string()),
        ..PartialMessages::default()
    };
    let overlaid = a.overlaid_with(&b);
    assert_eq!(overlaid.usage.as_deref(), Some("B"));
    assert_eq!(overlaid.commands.as_deref(), Some("C"));

    // Overlaying an empty catalog keeps the receiver's keys.
    let kept = a.overlaid_with(&PartialMessages::default());
    assert_eq!(kept.usage.as_deref(), Some("A"));
}
