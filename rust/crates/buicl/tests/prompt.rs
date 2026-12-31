//! Prompt coverage over borrowed streams: line prompts, numbered fallbacks,
//! key-driven lists and the shared edit machinery. Everything runs non-TTY,
//! so raw mode stays off and the assertions are deterministic.

#![cfg(feature = "prompt")]

use std::io::Cursor;
use std::sync::Arc;

#[cfg(unix)]
use buicl::prompt::EditorOptions;
use buicl::prompt::{
    apply_edit, is_cancel, parse_keys, render_edit, start_edit, AutocompleteOptions,
    CheckboxOptions, ConfirmOptions, ControlKey, DateOptions, DateValue, FilterListConfig, Key,
    MatchKind, MultilineOptions, NumberOptions, PasswordOptions, PromptError, PromptSession,
    SearchOptions, SelectOptions, TextOptions,
};

fn output_text(output: &[u8]) -> String {
    String::from_utf8(output.to_vec()).expect("output is utf-8")
}

#[test]
fn text_uses_default_and_retries_rejected_values() {
    let mut input = Cursor::new(b"\nab\nabcd\n".to_vec());
    let mut output = Vec::new();
    let mut session = PromptSession::with_streams(&mut input, &mut output);
    let options = TextOptions::new()
        .default_value("fallback")
        .validate(|value: &str| {
            if value.len() >= 4 {
                None
            } else {
                Some("too short".to_string())
            }
        });

    assert_eq!(session.text("Name", &options).unwrap(), "fallback");
    assert_eq!(session.text("Name", &options).unwrap(), "abcd");
    drop(session);
    assert!(output_text(&output).contains("too short"));
}

#[test]
fn confirm_answers_retries_and_defaults() {
    let mut input = Cursor::new(b"maybe\ny\nno\n\n".to_vec());
    let mut output = Vec::new();
    let mut session = PromptSession::with_streams(&mut input, &mut output);
    let options = ConfirmOptions::new().default_value(true);

    assert!(session.confirm("Sure?", &options).unwrap());
    assert!(!session.confirm("Again?", &options).unwrap());
    assert!(session.confirm("Empty?", &options).unwrap());
    drop(session);
    assert!(output_text(&output).contains("Please answer yes or no."));

    let mut input = Cursor::new(b"\n".to_vec());
    let mut output = Vec::new();
    let mut session = PromptSession::with_streams(&mut input, &mut output);
    assert!(!session.confirm("Sure?", &ConfirmOptions::new()).unwrap());
}

#[test]
fn number_rejects_non_numeric_fractional_and_out_of_range() {
    let mut input = Cursor::new(b"abc\n5.5\n0\n200\n42\n".to_vec());
    let mut output = Vec::new();
    let mut session = PromptSession::with_streams(&mut input, &mut output);
    let options = NumberOptions::new().min(1.0).max(100.0);

    assert_eq!(session.number("Port", &options).unwrap(), 42.0);
    drop(session);
    let text = output_text(&output);
    assert!(text.contains("Please enter a number."));
    assert!(text.contains("Please enter an integer."));
    assert!(text.contains("Enter a number greater than or equal to 1."));
    assert!(text.contains("Enter a number less than or equal to 100."));
}

#[test]
fn number_honours_defaults_and_fractional_mode() {
    let mut input = Cursor::new(b"\n2.5\n".to_vec());
    let mut output = Vec::new();
    let mut session = PromptSession::with_streams(&mut input, &mut output);

    assert_eq!(
        session
            .number("Count", &NumberOptions::new().default_value(10.0))
            .unwrap(),
        10.0
    );
    assert_eq!(
        session
            .number("Value", &NumberOptions::new().integer(false))
            .unwrap(),
        2.5
    );
}

#[test]
fn date_rejects_bad_dates_and_range_violations() {
    let mut input = Cursor::new(b"2026-02-30\n2020-01-01\n2026-12-31\n".to_vec());
    let mut output = Vec::new();
    let mut session = PromptSession::with_streams(&mut input, &mut output);
    let options = DateOptions::new().min(DateValue::new(2024, 1, 1).unwrap());

    assert_eq!(
        session.date("Day", &options).unwrap(),
        DateValue::new(2026, 12, 31).unwrap()
    );
    drop(session);
    let text = output_text(&output);
    assert!(text.contains("Enter a date as YYYY-MM-DD."));
    assert!(text.contains("Enter a date on or after 2024-01-01."));
}

#[test]
fn date_uses_default_and_validates_the_calendar() {
    let mut input = Cursor::new(b"\n".to_vec());
    let mut output = Vec::new();
    let mut session = PromptSession::with_streams(&mut input, &mut output);
    let default = DateValue::new(2026, 1, 1).unwrap();
    assert_eq!(
        session
            .date("Day", &DateOptions::new().default_value(default))
            .unwrap(),
        default
    );

    assert!(DateValue::new(2026, 2, 30).is_none());
    assert!(DateValue::new(2026, 2, 29).is_none());
    assert!(DateValue::new(2024, 2, 29).is_some());
    assert_eq!(DateValue::new(2026, 12, 31).unwrap().format(), "2026-12-31");
    assert_eq!(
        DateValue::new(2026, 1, 5).unwrap().to_string(),
        "2026-01-05"
    );
}

#[test]
fn multiline_stops_at_the_end_token_or_eof() {
    let mut input = Cursor::new(b"a\nb\n.\n".to_vec());
    let mut output = Vec::new();
    let mut session = PromptSession::with_streams(&mut input, &mut output);
    assert_eq!(
        session.multiline("Body", &MultilineOptions::new()).unwrap(),
        "a\nb"
    );

    // EOF after at least one line finishes the value instead of cancelling.
    let mut input = Cursor::new(b"x\ny\n".to_vec());
    let mut output = Vec::new();
    let mut session = PromptSession::with_streams(&mut input, &mut output);
    assert_eq!(
        session.multiline("Body", &MultilineOptions::new()).unwrap(),
        "x\ny"
    );

    // An empty body falls back to the default.
    let mut input = Cursor::new(b".\n".to_vec());
    let mut output = Vec::new();
    let mut session = PromptSession::with_streams(&mut input, &mut output);
    assert_eq!(
        session
            .multiline("Body", &MultilineOptions::new().default_value("nothing"))
            .unwrap(),
        "nothing"
    );

    // A custom terminator.
    let mut input = Cursor::new(b"a\nEND\n".to_vec());
    let mut output = Vec::new();
    let mut session = PromptSession::with_streams(&mut input, &mut output);
    assert_eq!(
        session
            .multiline("Body", &MultilineOptions::new().end("END"))
            .unwrap(),
        "a"
    );
}

#[test]
fn password_reads_a_line_when_not_interactive() {
    let mut input = Cursor::new(b"x\nsecret\n".to_vec());
    let mut output = Vec::new();
    let mut session = PromptSession::with_streams(&mut input, &mut output);
    let options = PasswordOptions::new().mask("*").validate(|value: &str| {
        if value.len() >= 6 {
            None
        } else {
            Some("too short".to_string())
        }
    });

    assert_eq!(session.password("Pass", &options).unwrap(), "secret");
    drop(session);
    assert!(output_text(&output).contains("too short"));
}

#[test]
fn password_edits_keys_and_masks_on_an_interactive_session() {
    // a, b, backspace, c, Ctrl+U (clear), "secret", enter.
    let mut input = Cursor::new(b"ab\x08c\x15secret\r".to_vec());
    let mut output = Vec::new();
    let mut session = PromptSession::with_streams(&mut input, &mut output).with_interactive(true);
    assert_eq!(
        session
            .password("Pass", &PasswordOptions::new().mask("*"))
            .unwrap(),
        "secret"
    );
    drop(session);
    assert!(output_text(&output).contains("***"));

    // Ctrl+C cancels.
    let mut input = Cursor::new(b"\x03".to_vec());
    let mut output = Vec::new();
    let mut session = PromptSession::with_streams(&mut input, &mut output).with_interactive(true);
    assert!(matches!(
        session.password("Pass", &PasswordOptions::new()),
        Err(PromptError::Cancelled(_))
    ));
}

#[test]
fn select_reads_numbers_retries_and_skips_disabled() {
    let mut input = Cursor::new(b"9\n2\n1\n".to_vec());
    let mut output = Vec::new();
    let mut session = PromptSession::with_streams(&mut input, &mut output);
    let options = SelectOptions::new().disabled(vec!["staging".to_string()]);

    assert_eq!(
        session
            .select("Mode", &["dev", "staging", "prod"], &options)
            .unwrap(),
        "dev"
    );
    drop(session);
    let text = output_text(&output);
    assert!(text.contains("  1) dev"));
    assert!(text.contains("  2) staging (disabled)"));
    assert!(text.contains("Choose a number from 1 to 3."));
    assert!(text.contains("Choice 2 is disabled."));
}

#[test]
fn select_rejects_broken_configuration() {
    let mut input = Cursor::new(Vec::new());
    let mut output = Vec::new();
    let mut session = PromptSession::with_streams(&mut input, &mut output);
    let none: &[&str] = &[];
    let choices = ["dev", "prod"];

    assert!(matches!(
        session.select("Mode", none, &SelectOptions::new()),
        Err(PromptError::InvalidArgument(_))
    ));
    assert!(matches!(
        session.select("Mode", &choices, &SelectOptions::new().initial("nope")),
        Err(PromptError::InvalidArgument(message)) if message.contains("is not a choice")
    ));
    assert!(matches!(
        session.select(
            "Mode",
            &choices,
            &SelectOptions::new()
                .disabled(vec!["dev".to_string()])
                .initial("dev")
        ),
        Err(PromptError::InvalidArgument(message)) if message.contains("is disabled")
    ));
    assert!(matches!(
        session.select("Mode", &choices, &SelectOptions::new().limit(0)),
        Err(PromptError::InvalidArgument(message)) if message.contains("positive integer")
    ));
}

#[test]
fn select_walks_choices_with_keys_and_cancels() {
    // Down + Enter picks the second choice, plain Enter the first, Ctrl+C cancels.
    let mut input = Cursor::new(b"\x1b[B\r\r\x03".to_vec());
    let mut output = Vec::new();
    let mut session = PromptSession::with_streams(&mut input, &mut output).with_interactive(true);
    let choices = ["dev", "staging", "prod"];

    assert_eq!(
        session
            .select("Mode", &choices, &SelectOptions::new().limit(2))
            .unwrap(),
        "staging"
    );
    assert_eq!(
        session
            .select("Mode", &choices, &SelectOptions::new())
            .unwrap(),
        "dev"
    );
    assert!(matches!(
        session.select("Mode", &choices, &SelectOptions::new()),
        Err(PromptError::Cancelled(_))
    ));
    drop(session);
    assert!(output_text(&output).contains("… 1 more"));
}

#[test]
fn checkbox_parses_selections_and_enforces_minimums() {
    let mut input = Cursor::new(b"x\n1,3\n1\n1,2\n\n".to_vec());
    let mut output = Vec::new();
    let mut session = PromptSession::with_streams(&mut input, &mut output);
    let choices = ["a", "b", "c", "d"];

    assert_eq!(
        session
            .checkbox("Pick", &choices, &CheckboxOptions::new())
            .unwrap(),
        vec!["a", "c"]
    );
    assert_eq!(
        session
            .checkbox("Pick", &choices, &CheckboxOptions::new().min(2))
            .unwrap(),
        vec!["a", "b"]
    );
    // An empty answer applies the declared defaults.
    assert_eq!(
        session
            .checkbox("Pick", &choices, &CheckboxOptions::new().defaults(vec![2]))
            .unwrap(),
        vec!["b"]
    );
    drop(session);
    let text = output_text(&output);
    assert!(text.contains("Choose numbers from 1 to 4, separated by spaces or commas."));
    assert!(text.contains("Choose at least 2."));
}

#[test]
fn checkbox_skips_disabled_and_enforces_maximums() {
    let mut input = Cursor::new(b"3\n1,4\n2\n".to_vec());
    let mut output = Vec::new();
    let mut session = PromptSession::with_streams(&mut input, &mut output);
    let choices = ["a", "b", "c", "d"];
    let options = CheckboxOptions::new()
        .disabled(vec!["c".to_string()])
        .max(1);

    assert_eq!(
        session.checkbox("Pick", &choices, &options).unwrap(),
        vec!["b"]
    );
    drop(session);
    let text = output_text(&output);
    assert!(text.contains("Choose only enabled numbers."));
    assert!(text.contains("Choose at most 1."));
}

#[test]
fn checkbox_rejects_broken_configuration() {
    let mut input = Cursor::new(Vec::new());
    let mut output = Vec::new();
    let mut session = PromptSession::with_streams(&mut input, &mut output);
    let none: &[&str] = &[];
    let choices = ["a", "b"];

    assert!(matches!(
        session.checkbox("Pick", none, &CheckboxOptions::new()),
        Err(PromptError::InvalidArgument(_))
    ));
    assert!(matches!(
        session.checkbox(
            "Pick",
            &choices,
            &CheckboxOptions::new().defaults(vec![3])
        ),
        Err(PromptError::InvalidArgument(message)) if message.contains("outside 1..2")
    ));
    assert!(matches!(
        session.checkbox(
            "Pick",
            &choices,
            &CheckboxOptions::new()
                .disabled(vec!["a".to_string()])
                .defaults(vec![1])
        ),
        Err(PromptError::InvalidArgument(message)) if message.contains("is disabled")
    ));
    assert!(matches!(
        session.checkbox("Pick", &choices, &CheckboxOptions::new().limit(0)),
        Err(PromptError::InvalidArgument(message)) if message.contains("positive integer")
    ));
}

#[test]
fn checkbox_toggles_selects_all_and_enforces_minimums_with_keys() {
    // Space toggles, Down moves, Enter accepts.
    let mut input = Cursor::new(b" \x1b[B \r".to_vec());
    let mut output = Vec::new();
    let mut session = PromptSession::with_streams(&mut input, &mut output).with_interactive(true);
    let choices = ["a", "b", "c"];

    assert_eq!(
        session
            .checkbox("Pick", &choices, &CheckboxOptions::new())
            .unwrap(),
        vec!["a", "b"]
    );

    // Enter with too few selections shows the problem; "a" selects everything.
    let mut input = Cursor::new(b"\ra\r".to_vec());
    let mut output = Vec::new();
    let mut session = PromptSession::with_streams(&mut input, &mut output).with_interactive(true);
    assert_eq!(
        session
            .checkbox("Pick", &choices, &CheckboxOptions::new().min(2))
            .unwrap(),
        vec!["a", "b", "c"]
    );
    drop(session);
    assert!(output_text(&output).contains("Choose at least 2."));

    // "q" cancels.
    let mut input = Cursor::new(b"q".to_vec());
    let mut output = Vec::new();
    let mut session = PromptSession::with_streams(&mut input, &mut output).with_interactive(true);
    assert!(matches!(
        session.checkbox("Pick", &choices, &CheckboxOptions::new()),
        Err(PromptError::Cancelled(_))
    ));
}

#[test]
fn search_matches_by_number_substring_and_reports_ambiguity() {
    let mut input = Cursor::new(b"2\nat\nhat\nzzz\n1\n".to_vec());
    let mut output = Vec::new();
    let mut session = PromptSession::with_streams(&mut input, &mut output);
    let choices = ["cat", "bat", "hat"];

    assert_eq!(
        session
            .search("Find", &choices, &SearchOptions::new())
            .unwrap(),
        "bat"
    );
    assert_eq!(
        session
            .search("Find", &choices, &SearchOptions::new())
            .unwrap(),
        "hat"
    );
    assert_eq!(
        session
            .search("Find", &choices, &SearchOptions::new())
            .unwrap(),
        "cat"
    );
    drop(session);
    let text = output_text(&output);
    assert!(text.contains("Matches cat, bat, hat. Be more specific."));
    assert!(text.contains("No match for \"zzz\"."));

    let mut input = Cursor::new(Vec::new());
    let mut output = Vec::new();
    let mut session = PromptSession::with_streams(&mut input, &mut output);
    let none: &[&str] = &[];
    assert!(matches!(
        session.search("Find", none, &SearchOptions::new()),
        Err(PromptError::InvalidArgument(_))
    ));
}

#[test]
fn autocomplete_exact_prefix_custom_and_substring_matches() {
    let choices = ["serve", "setup", "stop"];

    let mut input = Cursor::new(b"serve\nse\nxyz\nstop\n".to_vec());
    let mut output = Vec::new();
    let mut session = PromptSession::with_streams(&mut input, &mut output);
    let options = AutocompleteOptions::new();
    assert_eq!(
        session.autocomplete("Run", &choices, &options).unwrap(),
        "serve"
    );
    // An inexact answer falls back to the first prefix match.
    assert_eq!(
        session.autocomplete("Run", &choices, &options).unwrap(),
        "serve"
    );
    // A rejected answer retries with the list in the message.
    assert_eq!(
        session.autocomplete("Run", &choices, &options).unwrap(),
        "stop"
    );
    drop(session);
    assert!(output_text(&output).contains("Choose one of: serve, setup, stop"));

    let mut input = Cursor::new(b"custom\n".to_vec());
    let mut output = Vec::new();
    let mut session = PromptSession::with_streams(&mut input, &mut output);
    assert_eq!(
        session
            .autocomplete(
                "Run",
                &choices,
                &AutocompleteOptions::new().allow_custom(true)
            )
            .unwrap(),
        "custom"
    );

    let mut input = Cursor::new(b"top\n".to_vec());
    let mut output = Vec::new();
    let mut session = PromptSession::with_streams(&mut input, &mut output);
    assert_eq!(
        session
            .autocomplete(
                "Run",
                &choices,
                &AutocompleteOptions::new().match_kind(MatchKind::Substring)
            )
            .unwrap(),
        "stop"
    );
}

fn filter_config() -> FilterListConfig {
    let choices = ["cat", "dog", "bat"];
    FilterListConfig {
        message: "Pick".to_string(),
        limit: 10,
        matches: Arc::new(move |query: &str| {
            choices
                .iter()
                .filter(|choice| choice.contains(query))
                .map(|choice| choice.to_string())
                .collect()
        }),
        empty_hint: Some(Arc::new(|query: &str| {
            if query.is_empty() {
                None
            } else {
                Some("  no match".to_string())
            }
        })),
        accept: Arc::new(|_query, choice| choice.map(ToString::to_string)),
        complete: None,
    }
}

#[test]
fn filter_list_filters_navigates_and_accepts() {
    // Type a query, then Enter accepts the single match.
    let mut input = Cursor::new(b"d\r".to_vec());
    let mut output = Vec::new();
    let mut session = PromptSession::with_streams(&mut input, &mut output);
    assert_eq!(session.filter_list(&filter_config()).unwrap(), "dog");

    // Down moves the highlight over the full list.
    let mut input = Cursor::new(b"\x1b[B\r".to_vec());
    let mut output = Vec::new();
    let mut session = PromptSession::with_streams(&mut input, &mut output);
    assert_eq!(session.filter_list(&filter_config()).unwrap(), "dog");

    // An empty result draws the hint; Escape cancels.
    let mut input = Cursor::new(b"z\x1b".to_vec());
    let mut output = Vec::new();
    let mut session = PromptSession::with_streams(&mut input, &mut output);
    assert!(matches!(
        session.filter_list(&filter_config()),
        Err(PromptError::Cancelled(_))
    ));
    drop(session);
    assert!(output_text(&output).contains("no match"));
}

#[test]
fn filter_list_completes_with_tab() {
    let mut config = filter_config();
    config.complete = Some(Arc::new(|choice, _found| choice.map(ToString::to_string)));

    let mut input = Cursor::new(b"\t\r".to_vec());
    let mut output = Vec::new();
    let mut session = PromptSession::with_streams(&mut input, &mut output);
    assert_eq!(session.filter_list(&config).unwrap(), "cat");
}

#[cfg(unix)]
#[test]
fn editor_runs_the_command_and_reports_failures() {
    let mut input = Cursor::new(Vec::new());
    let mut output = Vec::new();
    let mut session = PromptSession::with_streams(&mut input, &mut output);

    let options = EditorOptions::new().command("true").default_value("hello");
    assert_eq!(session.editor("Edit", &options).unwrap(), "hello");

    let bad = EditorOptions::new().command("false");
    assert!(matches!(
        session.editor("Edit", &bad),
        Err(PromptError::Other(message)) if message.contains("editor exited with code 1")
    ));
}

#[test]
fn parse_keys_decodes_sequences_controls_and_pending_escapes() {
    let (keys, pending) = parse_keys("\u{1b}[A\u{1b}[B\u{1b}[3~\u{1b}[H\u{1b}OF");
    assert_eq!(
        keys,
        vec![Key::Up, Key::Down, Key::Delete, Key::Home, Key::End]
    );
    assert_eq!(pending, "");

    let (keys, pending) = parse_keys("\u{1}x\r \t\u{7f}\u{8}");
    assert_eq!(
        keys,
        vec![
            Key::Control(ControlKey::A),
            Key::Char('x'),
            Key::Enter,
            Key::Space,
            Key::Tab,
            Key::Backspace,
            Key::Backspace,
        ]
    );
    assert_eq!(pending, "");

    // Alt drops the ESC; an incomplete CSI stays pending.
    let (keys, pending) = parse_keys("\u{1b}z\u{1b}[");
    assert_eq!(keys, vec![Key::Char('z')]);
    assert_eq!(pending, "\u{1b}[");

    // Unknown sequences are consumed without a key.
    let (keys, pending) = parse_keys("\u{1b}[99~x");
    assert_eq!(keys, vec![Key::Char('x')]);
    assert_eq!(pending, "");
}

#[test]
fn edit_keys_move_delete_and_shape_the_rendered_line() {
    let state = start_edit("hello world");
    let state = apply_edit(&state, &Key::Left);
    let state = apply_edit(&state, &Key::Delete);
    assert_eq!(state.value, "hello worl");

    let state = apply_edit(&state, &Key::Home);
    assert_eq!(state.cursor, 0);
    let state = apply_edit(&state, &Key::End);
    assert_eq!(state.cursor, state.value.len());

    let state = apply_edit(&state, &Key::Backspace);
    let state = apply_edit(&state, &Key::Space);
    let state = apply_edit(&state, &Key::Char('!'));
    assert_eq!(state.value, "hello wor !");

    let cleared = apply_edit(&state, &Key::Control(ControlKey::U));
    assert_eq!(cleared.value, "");

    let state = start_edit("one two");
    let killed = apply_edit(
        &apply_edit(&state, &Key::Home),
        &Key::Control(ControlKey::K),
    );
    assert_eq!(killed.value, "");
    let word = apply_edit(&state, &Key::Control(ControlKey::W));
    assert!(!word.value.contains("two"));
    assert!(word.value.starts_with("one"));

    let state = start_edit("ab");
    let at_start = apply_edit(&state, &Key::Control(ControlKey::A));
    assert_eq!(at_start.cursor, 0);
    let at_end = apply_edit(&at_start, &Key::Control(ControlKey::E));
    assert_eq!(at_end.cursor, 2);

    let middle = apply_edit(&start_edit("ab"), &Key::Left);
    assert_eq!(render_edit(&middle), "a▏b");
}

#[test]
fn cancel_keys_and_error_displays() {
    assert!(is_cancel(&Key::Escape));
    assert!(is_cancel(&Key::Cancel));
    assert!(is_cancel(&Key::Control(ControlKey::D)));
    assert!(!is_cancel(&Key::Char('c')));
    assert!(!is_cancel(&Key::Enter));

    assert_eq!(PromptError::invalid("bad").to_string(), "bad");
    assert_eq!(
        buicl::prompt::PromptCancelledError::new().to_string(),
        "prompt cancelled"
    );
}

#[test]
fn end_of_input_cancels_line_prompts_and_yields_no_keys() {
    let mut input = Cursor::new(Vec::new());
    let mut output = Vec::new();
    let mut session = PromptSession::with_streams(&mut input, &mut output);

    assert!(matches!(
        session.question("Q: "),
        Err(PromptError::Cancelled(_))
    ));
    assert!(session.next_key().unwrap().is_none());
    assert!(!session.is_interactive());
}
