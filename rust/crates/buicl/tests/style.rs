//! Colour detection and the painter switch: the same rendering code must
//! produce plain text when output is piped or colour is disabled.

use std::collections::HashMap;

use buicl::{create_painter, detect_color};

fn env(pairs: &[(&str, &str)]) -> HashMap<String, String> {
    pairs
        .iter()
        .map(|(k, v)| (k.to_string(), v.to_string()))
        .collect()
}

#[test]
fn force_color_wins_over_everything() {
    assert!(detect_color(&env(&[("FORCE_COLOR", "1")]), false));
    assert!(detect_color(&env(&[("FORCE_COLOR", "2")]), false));
    assert!(detect_color(
        &env(&[("FORCE_COLOR", "1"), ("NO_COLOR", "1")]),
        false
    ));
    assert!(detect_color(
        &env(&[("FORCE_COLOR", "1"), ("TERM", "dumb")]),
        false
    ));
}

#[test]
fn force_color_zero_disables_and_empty_falls_through() {
    // FORCE_COLOR=0 disables outright; an empty value falls through.
    assert!(!detect_color(&env(&[("FORCE_COLOR", "0")]), true));
    assert!(!detect_color(&env(&[("FORCE_COLOR", "0")]), false));
    assert!(detect_color(&env(&[("FORCE_COLOR", "")]), true));
    assert!(!detect_color(&env(&[("FORCE_COLOR", "")]), false));
}

#[test]
fn no_color_disables_even_a_terminal() {
    assert!(!detect_color(&env(&[("NO_COLOR", "1")]), true));
    assert!(!detect_color(&env(&[("NO_COLOR", "anything")]), true));
    // An empty NO_COLOR is ignored, per the spec's "when present and non-empty".
    assert!(detect_color(&env(&[("NO_COLOR", "")]), true));
    assert!(!detect_color(&env(&[("NO_COLOR", "")]), false));
}

#[test]
fn dumb_term_and_pipes_stay_plain() {
    assert!(!detect_color(&env(&[("TERM", "dumb")]), true));
    assert!(detect_color(&env(&[("TERM", "xterm-256color")]), true));
    assert!(!detect_color(&env(&[]), false));
    assert!(detect_color(&env(&[]), true));
}

#[test]
fn painter_wraps_only_when_enabled() {
    let on = create_painter(true);
    assert_eq!(on.bold("x"), "\u{1b}[1mx\u{1b}[0m");
    assert_eq!(on.dim("x"), "\u{1b}[2mx\u{1b}[0m");
    assert_eq!(on.red("x"), "\u{1b}[31mx\u{1b}[0m");
    assert_eq!(on.green("x"), "\u{1b}[32mx\u{1b}[0m");
    assert_eq!(on.yellow("x"), "\u{1b}[33mx\u{1b}[0m");
    assert_eq!(on.cyan("x"), "\u{1b}[36mx\u{1b}[0m");

    let off = create_painter(false);
    assert!(!off.enabled);
    for text in ["x", "界", ""] {
        assert_eq!(off.bold(text), text);
        assert_eq!(off.dim(text), text);
        assert_eq!(off.red(text), text);
        assert_eq!(off.green(text), text);
        assert_eq!(off.yellow(text), text);
        assert_eq!(off.cyan(text), text);
    }
}
