#![cfg(feature = "config")]

use std::collections::HashMap;
use std::path::PathBuf;

use buicl::config::{
    apply_env_overrides, assert_app_name, find_up, load_config, merge_defaults, parse_json,
    save_config, stringify_json, strip_proto_keys, JsonValue, LoadConfigOptions, Pretty,
    SaveConfigOptions,
};
#[cfg(unix)]
use buicl::config::{config_path, config_paths};

fn tempdir(tag: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("buicl-config-test-{}-{tag}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

fn env(pairs: &[(&str, &str)]) -> HashMap<String, String> {
    pairs
        .iter()
        .map(|(k, v)| (k.to_string(), v.to_string()))
        .collect()
}

fn obj(pairs: Vec<(&str, JsonValue)>) -> JsonValue {
    JsonValue::Object(pairs.into_iter().map(|(k, v)| (k.to_string(), v)).collect())
}

#[test]
fn app_name_validation() {
    assert!(assert_app_name("otenki").is_ok());
    assert!(assert_app_name("my.app-1_x").is_ok());
    let err = assert_app_name("../escape").err().unwrap();
    assert!(
        err.message().contains("invalid app name '../escape'"),
        "{}",
        err.message()
    );
    assert!(assert_app_name("").is_err());
}

#[test]
#[cfg(unix)]
fn xdg_paths() {
    let home = "/home/tester";
    // XDG_CONFIG_HOME wins when absolute.
    let opts =
        buicl::ConfigPathOptions::new().env(env(&[("XDG_CONFIG_HOME", "/xdg"), ("HOME", home)]));
    assert_eq!(
        config_path("app", &opts),
        PathBuf::from("/xdg/app/config.json")
    );

    // Relative XDG_CONFIG_HOME is ignored.
    let opts = buicl::ConfigPathOptions::new()
        .env(env(&[("XDG_CONFIG_HOME", "relative"), ("HOME", home)]));
    assert_eq!(
        config_path("app", &opts),
        PathBuf::from("/home/tester/.config/app/config.json")
    );

    // System dirs follow, relative entries dropped, duplicates removed.
    let opts = buicl::ConfigPathOptions::new().env(env(&[
        ("HOME", home),
        (
            "XDG_CONFIG_DIRS",
            "/etc/xdg:relative:/usr/share/xdg:/etc/xdg",
        ),
    ]));
    assert_eq!(
        config_paths("app", &opts),
        vec![
            PathBuf::from("/home/tester/.config/app/config.json"),
            PathBuf::from("/etc/xdg/app/config.json"),
            PathBuf::from("/usr/share/xdg/app/config.json"),
        ]
    );
}

#[test]
fn json_round_trip_and_stringify_shapes() {
    let value = parse_json(r#"{"a":[1,true,null,"x\n"],"b":{}}"#).unwrap();
    assert_eq!(
        stringify_json(&value, None),
        r#"{"a":[1,true,null,"x\n"],"b":{}}"#
    );
    assert_eq!(
        stringify_json(&value, Some(2)),
        "{\n  \"a\": [\n    1,\n    true,\n    null,\n    \"x\\n\"\n  ],\n  \"b\": {}\n}"
    );
    assert!(parse_json("{").is_err());
    assert!(parse_json("01").is_err());
    assert!(parse_json("[1,]").is_err());
    assert_eq!(
        parse_json(r#""\ud83d\ude00""#).unwrap(),
        JsonValue::String("😀".into())
    );
}

#[test]
fn merge_defaults_recurses_and_strips_proto() {
    let defaults = obj(vec![(
        "ui",
        obj(vec![
            ("color", JsonValue::String("always".into())),
            ("width", JsonValue::Number(80.0)),
        ]),
    )]);
    let value = obj(vec![(
        "ui",
        obj(vec![("color", JsonValue::String("auto".into()))]),
    )]);
    let merged = merge_defaults(&defaults, &value);
    assert_eq!(
        merged.get("ui").and_then(|ui| ui.get("width")),
        Some(&JsonValue::Number(80.0))
    );
    assert_eq!(
        merged.get("ui").and_then(|ui| ui.get("color")),
        Some(&JsonValue::String("auto".into()))
    );

    let dirty =
        parse_json(r#"{"__proto__":{"polluted":true},"a":[{"__proto__":1,"keep":2}]}"#).unwrap();
    let clean = strip_proto_keys(&dirty);
    assert_eq!(stringify_json(&clean, None), r#"{"a":[{"keep":2}]}"#);
    // mergeDefaults skips __proto__ unless defaults own it.
    let merged = merge_defaults(&obj(vec![]), &dirty);
    assert_eq!(
        stringify_json(&merged, None),
        r#"{"a":[{"__proto__":1,"keep":2}]}"#
    );
}

#[test]
fn env_overrides_only_existing_leaves() {
    let data = obj(vec![
        (
            "ui",
            obj(vec![
                ("color", JsonValue::String("auto".into())),
                ("width", JsonValue::Number(80.0)),
            ]),
        ),
        ("retries", JsonValue::Number(3.0)),
    ]);
    let env = env(&[
        ("APP_UI__COLOR", "\"never\""),
        ("APP_UI__WIDTH", "120"),
        ("APP_NEW__KEY", "ignored"),
        ("APP_RETRIES", "oops"),
    ]);
    let out = apply_env_overrides(&data, "APP", &env);
    assert_eq!(
        out.get("ui").and_then(|ui| ui.get("color")),
        Some(&JsonValue::String("never".into()))
    );
    assert_eq!(
        out.get("ui").and_then(|ui| ui.get("width")),
        Some(&JsonValue::Number(120.0))
    );
    assert_eq!(out.get("retries"), Some(&JsonValue::String("oops".into())));
    assert!(out.get("new").is_none());
}

#[test]
fn env_override_keys_keep_underscore_segments() {
    // The TS port does not trim underscores from a segment, so a leading or
    // trailing non-alphanumeric key changes the variable name.
    let data = obj(vec![
        ("_private", JsonValue::String("x".into())),
        ("trailing_", JsonValue::String("y".into())),
    ]);
    let env = env(&[
        ("APP__PRIVATE", "secret"),
        ("APP_TRAILING_", "\"t\""),
        // The trimmed spellings must NOT match.
        ("APP_PRIVATE", "wrong"),
        ("APP_TRAILING", "wrong"),
    ]);
    let out = apply_env_overrides(&data, "APP", &env);
    assert_eq!(
        out.get("_private"),
        Some(&JsonValue::String("secret".into()))
    );
    assert_eq!(out.get("trailing_"), Some(&JsonValue::String("t".into())));
}

#[test]
fn stringify_matches_json_stringify_semantics() {
    // JSON has no Infinity/NaN: JSON.stringify emits null for them.
    assert_eq!(
        stringify_json(&JsonValue::Number(f64::INFINITY), None),
        "null"
    );
    assert_eq!(stringify_json(&JsonValue::Number(f64::NAN), None), "null");
    if let Ok(overflow) = parse_json("1e999") {
        assert_eq!(stringify_json(&overflow, None), "null");
    }

    // indent 0 is compact (JS treats <1 as no indentation)...
    let nested = obj(vec![("a", obj(vec![("b", JsonValue::Number(1.0))]))]);
    assert_eq!(stringify_json(&nested, Some(0)), r#"{"a":{"b":1}}"#);
    // ...and a numeric indent is clamped to 10 spaces per depth level.
    let wide = stringify_json(&nested, Some(11));
    let a_indent = " ".repeat(10);
    let b_indent = " ".repeat(20);
    assert!(
        wide.contains(&format!("\n{a_indent}\"a\"")),
        "expected 10-space indent for level 1, got:\n{wide}"
    );
    assert!(
        wide.contains(&format!("\n{b_indent}\"b\"")),
        "expected 20-space indent for level 2, got:\n{wide}"
    );
}

#[test]
fn load_missing_explicit_invalid_and_defaults() {
    let dir = tempdir("load");
    let home = dir.display().to_string();

    // Missing file -> defaults, env overrides still applied.
    let source = load_config(
        LoadConfigOptions::<JsonValue>::new("app")
            .home(&home)
            .env(env(&[("APP_MODE", "x")]))
            .env_prefix("APP")
            .defaults(obj(vec![("mode", JsonValue::String("auto".into()))])),
    )
    .unwrap();
    assert!(source.path.is_none());
    assert_eq!(
        source.data.get("mode"),
        Some(&JsonValue::String("x".into()))
    );

    // Explicit missing file is an error.
    let missing = dir.join("nope.json");
    let err = load_config(
        LoadConfigOptions::<JsonValue>::new("app")
            .home(&home)
            .file(&missing),
    )
    .err()
    .unwrap();
    assert!(
        err.message().contains("config file not found:"),
        "{}",
        err.message()
    );

    // Malformed JSON is an error naming the file.
    let bad = dir.join("bad.json");
    std::fs::write(&bad, "{oops").unwrap();
    let err = load_config(LoadConfigOptions::<JsonValue>::new("app").file(&bad))
        .err()
        .unwrap();
    assert!(
        err.message().starts_with("invalid JSON in "),
        "{}",
        err.message()
    );

    // Validator rejection wraps with the path filled in.
    let err = load_config(
        LoadConfigOptions::<JsonValue>::new("app")
            .home(&home)
            .validate(|_data, _path| Err(buicl::ConfigError::new("no good"))),
    )
    .err()
    .unwrap();
    assert_eq!(err.message(), "no good");
    assert!(err.path.is_some());

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn load_merges_defaults_under_file() {
    let dir = tempdir("merge");
    let app_dir = dir.join(".config/app");
    std::fs::create_dir_all(&app_dir).unwrap();
    std::fs::write(app_dir.join("config.json"), r#"{"ui":{"color":"auto"}}"#).unwrap();
    let source = load_config(
        LoadConfigOptions::<JsonValue>::new("app")
            .home(dir.display().to_string())
            .env(env(&[]))
            .defaults(obj(vec![(
                "ui",
                obj(vec![
                    ("color", JsonValue::String("always".into())),
                    ("width", JsonValue::Number(80.0)),
                ]),
            )])),
    )
    .unwrap();
    assert_eq!(source.path, Some(app_dir.join("config.json")));
    assert_eq!(
        source.data.get("ui").and_then(|ui| ui.get("width")),
        Some(&JsonValue::Number(80.0))
    );
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn save_pretty_merge_and_atomicity() {
    let dir = tempdir("save");
    let file = dir.join("nested/config.json");
    let written = save_config(
        SaveConfigOptions::new("app", obj(vec![("a", JsonValue::Number(1.0))]))
            .file(&file)
            .pretty(Pretty::Two),
    )
    .unwrap();
    assert_eq!(written, file);
    assert_eq!(
        std::fs::read_to_string(&file).unwrap(),
        "{\n  \"a\": 1\n}\n"
    );

    // Merge over the existing file.
    save_config(
        SaveConfigOptions::new("app", obj(vec![("b", JsonValue::Number(2.0))]))
            .file(&file)
            .merge(true),
    )
    .unwrap();
    let merged: JsonValue = parse_json(&std::fs::read_to_string(&file).unwrap()).unwrap();
    assert_eq!(merged.get("a"), Some(&JsonValue::Number(1.0)));
    assert_eq!(merged.get("b"), Some(&JsonValue::Number(2.0)));

    // Compact form.
    save_config(
        SaveConfigOptions::new("app", obj(vec![("z", JsonValue::Bool(true))]))
            .file(&file)
            .pretty(Pretty::Compact),
    )
    .unwrap();
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "{\"z\":true}\n");

    // No temp files left behind.
    let leftovers: Vec<_> = std::fs::read_dir(dir.join("nested"))
        .unwrap()
        .filter_map(|e| e.ok())
        .filter(|e| e.file_name().to_string_lossy().contains(".tmp"))
        .collect();
    assert!(leftovers.is_empty(), "temp files left: {leftovers:?}");

    assert!(buicl::config_exists(
        &buicl::ConfigLocation::new("app").file(&file)
    ));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn find_up_walks_ancestors() {
    let dir = tempdir("findup");
    let deep = dir.join("a/b/c");
    std::fs::create_dir_all(&deep).unwrap();
    std::fs::write(dir.join("marker.txt"), "x").unwrap();
    assert_eq!(
        find_up("marker.txt", Some(&deep)),
        Some(dir.join("marker.txt"))
    );
    assert_eq!(find_up("absent-marker.txt", Some(&deep)), None);
    let _ = std::fs::remove_dir_all(&dir);
}
