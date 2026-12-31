//! Unit coverage for the shared helpers: flag spelling, sanitising, and the
//! JavaScript-compatible number semantics the help and error texts rely on.

use buicl::arg::{self, ArgSpec, Value};
use buicl::util::{
    env_names, flag_label, is_deprecated, is_repeated, is_switch, is_value_like, js_format_number,
    js_number, json_stringify, kebab, sanitize, utf16_len,
};

#[test]
fn kebab_spells_flag_names_like_typescript() {
    assert_eq!(kebab("dryRun"), "dry-run");
    assert_eq!(kebab("port"), "port");
    assert_eq!(kebab("aB"), "a-b");
    assert_eq!(kebab("already-kebab"), "already-kebab");
}

#[test]
fn repeated_and_switch_classification() {
    let repeated: ArgSpec = arg::string().multiple(true).into();
    assert!(is_repeated(&repeated));
    assert!(!is_switch(&repeated));

    let flag: ArgSpec = arg::boolean().into();
    assert!(!is_repeated(&flag));
    assert!(is_switch(&flag));

    let counter: ArgSpec = arg::count().into();
    assert!(!is_repeated(&counter));
    assert!(is_switch(&counter));

    let repeated_positional: ArgSpec = arg::positional().multiple(true).into();
    assert!(is_repeated(&repeated_positional));
}

#[test]
fn env_fallbacks_keep_declaration_order() {
    let spec: ArgSpec = arg::string().env("PORT").env_also("APP_PORT").into();
    assert_eq!(env_names(&spec), ["PORT", "APP_PORT"]);

    let plain: ArgSpec = arg::string().into();
    assert!(env_names(&plain).is_empty());
}

#[test]
fn flag_label_shows_short_and_placeholder() {
    let with_short: ArgSpec = arg::string().short('p').into();
    assert_eq!(flag_label("port", &with_short), "-p, --port");

    let long_only: ArgSpec = arg::string().into();
    assert_eq!(flag_label("verbose", &long_only), "--verbose");

    let custom: ArgSpec = arg::custom(|raw: &str| Ok::<_, String>(Value::String(raw.to_string())))
        .placeholder("url")
        .into();
    assert_eq!(flag_label("endpoint", &custom), "--endpoint <url>");

    let custom_default: ArgSpec =
        arg::custom(|raw: &str| Ok::<_, String>(Value::String(raw.to_string()))).into();
    assert_eq!(
        flag_label("endpoint", &custom_default),
        "--endpoint <value>"
    );
}

#[test]
fn deprecation_is_visible_only_when_declared() {
    let plain: ArgSpec = arg::string().into();
    assert!(!is_deprecated(&plain));

    let flag: ArgSpec = arg::string().deprecated().into();
    assert!(is_deprecated(&flag));

    let reasoned: ArgSpec = arg::string().deprecated_with_reason("use --new").into();
    assert!(is_deprecated(&reasoned));
}

#[test]
fn sanitize_flattens_newlines_and_strips_controls() {
    assert_eq!(sanitize("a\nb"), "a b");
    assert_eq!(sanitize("a\r\n\rb"), "a b");
    assert_eq!(sanitize("keep\ttab"), "keep\ttab");
    // C0 (except tab), DEL and C1 controls are dropped.
    assert_eq!(sanitize("a\u{7}b\u{9f}c"), "abc");
    // An ANSI escape cannot forge output: the ESC byte goes, the text stays.
    assert_eq!(sanitize("a\u{1b}[31mred"), "a[31mred");
}

#[test]
fn value_like_tokens_keep_negative_numbers() {
    assert!(is_value_like("-"));
    assert!(is_value_like("plain"));
    assert!(is_value_like("-33.86"));
    assert!(is_value_like("-.5"));
    assert!(!is_value_like("--flag"));
    assert!(!is_value_like("-abc"));
    assert!(!is_value_like("-."));
}

#[test]
fn utf16_len_matches_javascript_string_length() {
    assert_eq!(utf16_len("abc"), 3);
    assert_eq!(utf16_len("a界"), 2);
    assert_eq!(utf16_len("😀"), 2);
    assert_eq!(utf16_len("a😀b"), 4);
}

#[test]
fn js_number_follows_the_ecmascript_number_conversion() {
    assert_eq!(js_number(""), 0.0);
    assert_eq!(js_number("  42  "), 42.0);
    assert_eq!(js_number("12.5"), 12.5);
    assert_eq!(js_number("-33.86"), -33.86);
    assert_eq!(js_number("0x10"), 16.0);
    assert_eq!(js_number("0b101"), 5.0);
    assert_eq!(js_number("0o17"), 15.0);
    assert_eq!(js_number("Infinity"), f64::INFINITY);
    assert_eq!(js_number("+Infinity"), f64::INFINITY);
    assert_eq!(js_number("-Infinity"), -f64::INFINITY);

    for rejected in ["abc", "0x", "12abc", "0xg", "0x-10", "0x+10", "-0x10"] {
        assert!(
            js_number(rejected).is_nan(),
            "expected NaN for {rejected:?}"
        );
    }

    // The full ECMAScript WhiteSpace + LineTerminator set is trimmed, not just
    // ASCII spaces (ideographic space, BOM and line separator included).
    for padded in [
        "\u{3000}5\u{3000}",
        "\u{FEFF}5",
        "5\u{2028}",
        "\u{00A0}5\u{00A0}",
        "\t 5 \n",
    ] {
        assert_eq!(js_number(padded), 5.0, "padded {padded:?}");
    }
    // U+0085 (NEL) is deliberately absent from the JS whitespace set.
    assert!(js_number("\u{85}5").is_nan());
}

#[test]
fn js_format_number_matches_javascript_string() {
    assert_eq!(js_format_number(0.0), "0");
    assert_eq!(js_format_number(-0.0), "0");
    assert_eq!(js_format_number(3000.0), "3000");
    assert_eq!(js_format_number(-3000.0), "-3000");
    assert_eq!(js_format_number(1.5), "1.5");
    assert_eq!(js_format_number(123.456), "123.456");
    assert_eq!(js_format_number(65535.0), "65535");
    // Integers keep every digit up to 1e21, exponent form after it.
    assert_eq!(js_format_number(1e15), "1000000000000000");
    assert_eq!(js_format_number(1e16), "10000000000000000");
    assert_eq!(js_format_number(1e20), "100000000000000000000");
    assert_eq!(js_format_number(1e21), "1e+21");
    // Below 1e-6 JavaScript switches to exponent form too.
    assert_eq!(js_format_number(1e-6), "0.000001");
    assert_eq!(js_format_number(0.0000015), "0.0000015");
    assert_eq!(js_format_number(1e-7), "1e-7");
    assert_eq!(js_format_number(1.5e-7), "1.5e-7");
    assert_eq!(js_format_number(5e-8), "5e-8");
    assert_eq!(js_format_number(1.2e-7), "1.2e-7");
    assert_eq!(js_format_number(9.999999e-7), "9.999999e-7");
    assert_eq!(js_format_number(f64::NAN), "NaN");
    assert_eq!(js_format_number(f64::INFINITY), "Infinity");
    assert_eq!(js_format_number(-f64::INFINITY), "-Infinity");
}

#[test]
fn json_stringify_escapes_like_json_stringify() {
    assert_eq!(json_stringify("abc"), "\"abc\"");
    assert_eq!(json_stringify("a\"b"), "\"a\\\"b\"");
    assert_eq!(json_stringify("a\\b"), "\"a\\\\b\"");
    assert_eq!(json_stringify("a\nb"), "\"a\\nb\"");
    assert_eq!(json_stringify("a\rb"), "\"a\\rb\"");
    assert_eq!(json_stringify("a\tb"), "\"a\\tb\"");
    assert_eq!(json_stringify("a\u{8}b"), "\"a\\bb\"");
    assert_eq!(json_stringify("a\u{c}b"), "\"a\\fb\"");
    assert_eq!(json_stringify("a\u{1}b"), "\"a\\u0001b\"");
    // Non-ASCII passes through, as JSON.stringify does not escape it.
    assert_eq!(json_stringify("界"), "\"界\"");
}
