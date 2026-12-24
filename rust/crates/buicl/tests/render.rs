#![cfg(feature = "render")]

use std::sync::Arc;

use buicl::render::{
    columns, logger, spinner, table, Align, ColumnsOptions, Direction, LogLevel, LoggerOptions,
    MaxWidth, SpinnerOptions, TableOptions,
};
use buicl::testing::CaptureIo;
use buicl::{create_painter, Io};

fn rows(data: &[&[&str]]) -> Vec<Vec<String>> {
    data.iter()
        .map(|r| r.iter().map(|s| s.to_string()).collect())
        .collect()
}

#[test]
fn table_aligns_and_trims() {
    let out = table(
        &TableOptions::new(rows(&[&["a", "1"], &["bb", "22"]]))
            .head(rows(&[&["Name", "Val"]])[0].clone())
            .align(vec![Align::Left, Align::Right]),
    );
    assert_eq!(out, "Name  Val\na       1\nbb     22");
}

#[test]
fn table_wraps_cells() {
    let out = table(&TableOptions::new(rows(&[&["hello world foo"]])).max_width(MaxWidth::One(5)));
    assert_eq!(out, "hello\n worl\nd foo"); // TS wrapText boundary quirk, matched byte-for-byte
}

#[test]
fn table_empty_is_empty() {
    assert_eq!(table(&TableOptions::new(vec![])), "");
}

#[test]
fn columns_row_and_column() {
    assert_eq!(
        columns(&["a", "bb", "ccc"], &ColumnsOptions::new().width(10)),
        "a    bb\nccc"
    );
    assert_eq!(
        columns(
            &["a", "bb", "ccc", "dd"],
            &ColumnsOptions::new().width(10).direction(Direction::Column),
        ),
        "a    ccc\nbb   dd"
    );
    assert_eq!(columns(&[], &ColumnsOptions::default()), "");
}

#[test]
fn logger_levels_scope_and_child() {
    let io = CaptureIo::new();
    let log = logger(&io, LoggerOptions::new().level(LogLevel::Info).scope("mod"));
    log.debug("hidden");
    log.info("hello");
    log.warn("careful");
    log.child("sub").error("bad");
    assert_eq!(io.stdout_text(), "[mod] hello\n");
    assert_eq!(
        io.stderr_text(),
        "[mod] warning: careful\n[mod.sub] error: bad\n"
    );
}

#[test]
fn logger_silent_disables() {
    let io = CaptureIo::new();
    let log = logger(&io, LoggerOptions::new().level(LogLevel::Silent));
    log.error("nope");
    assert_eq!(io.stdout_text(), "");
    assert_eq!(io.stderr_text(), "");
}

#[test]
fn spinner_non_tty_prints_only_final_lines() {
    let io = Arc::new(CaptureIo::new());
    let spin = spinner(io.clone() as Arc<dyn Io>, SpinnerOptions::default());
    spin.start("working");
    spin.update("still");
    spin.stop(Some("done"));
    spin.succeed(Some("ok"));
    spin.fail(None);
    assert_eq!(io.stdout_text(), "done\n✔ ok\n✖\n");
}

#[test]
fn spinner_elapsed_suffix_on_non_tty() {
    let io = Arc::new(CaptureIo::new());
    let spin = spinner(
        io.clone() as Arc<dyn Io>,
        SpinnerOptions::default().elapsed(true),
    );
    spin.start("working");
    spin.succeed(None);
    let out = io.stdout_text();
    assert!(out.starts_with("✔ working ("), "{out}");
    assert!(out.ends_with("s)\n"), "{out}");
}

#[test]
fn table_header_bold_with_painter() {
    let out = table(
        &TableOptions::new(rows(&[&["x"]]))
            .head(vec!["H".to_string()])
            .painter(create_painter(true)),
    );
    assert!(out.contains("\u{1b}[1mH"), "{out:?}");
}
