//! Interactive prompts over readable/writable streams.
//!
//! Port of `packages/prompt`. Where TypeScript threads `input`/`output`
//! stream options through every call (and shares a line reader per stream
//! with a WeakMap), Rust drivers hold one [`PromptSession`]: it owns the
//! buffered line queue across calls, so `text("A")` followed by `text("B")`
//! over a pipe still delivers both answers. The default session reads the
//! process stdin/stdout; tests drive `Cursor` streams.
//!
//! Line prompts live in the `text`/`confirm`/`multiline`/`date`/`number`
//! methods, key-driven lists in `select`/`checkbox`, filterable prompts in
//! `search`/`autocomplete`, masked input in `password`, and the shared
//! external-editor prompt in `editor`.

use std::collections::VecDeque;
use std::io::{self, BufRead, IsTerminal, Write};
use std::sync::{Mutex, OnceLock};

use crate::width::wrap_text;

mod edit;
mod editor;
mod error;
mod key;
mod list;
mod nav;
mod search;
mod terminal;
mod text;

pub use edit::{apply_edit, render_edit, start_edit, EditState};
pub use editor::EditorOptions;
pub use error::{PromptCancelledError, PromptError, PromptResult};
pub use key::{is_cancel, parse_keys, ControlKey, Key};
pub use list::{CheckboxOptions, FilterListConfig, SelectOptions};
pub use search::{AutocompleteOptions, MatchKind, SearchOptions};
pub use text::{
    ConfirmOptions, DateOptions, DateValue, MultilineOptions, NumberOptions, PasswordOptions,
    TextOptions,
};

use nav::{edge_index, is_cancel_key, navigate_index, window_start};
use terminal::{decode_utf8_partial, poll_stdin, raw_mode_enable, raw_mode_restore, RawGuard};

// --------------------------------------------------------------- session

enum InputKind<'a> {
    Borrowed(&'a mut dyn BufRead),
    Stdin,
}

enum OutputKind<'a> {
    Borrowed(&'a mut dyn Write),
    Stdout,
}

static STDIN: OnceLock<Mutex<io::BufReader<io::Stdin>>> = OnceLock::new();

fn stdin_buffer() -> &'static Mutex<io::BufReader<io::Stdin>> {
    STDIN.get_or_init(|| Mutex::new(io::BufReader::new(io::stdin())))
}

/// One prompt conversation over a pair of streams.
///
/// The line queue and the pending key buffer live here, so successive
/// prompts on the same session keep buffered input instead of losing it
/// (the TS reader's per-stream queue, as an owned value).
pub struct PromptSession<'a> {
    input: InputKind<'a>,
    output: OutputKind<'a>,
    interactive: bool,
    fd_backed: bool,
    columns: Option<usize>,
    lines: VecDeque<String>,
    ended: bool,
    key_queue: VecDeque<Key>,
    key_pending: String,
    key_leftover: Vec<u8>,
    raw_saved: Option<RawGuard>,
}

impl<'a> PromptSession<'a> {
    /// The process stdin/stdout session. Interactive when both are terminals
    /// (and raw mode is available on this platform).
    pub fn new() -> Self {
        let interactive = io::stdin().is_terminal() && io::stdout().is_terminal() && cfg!(unix);
        PromptSession {
            input: InputKind::Stdin,
            output: OutputKind::Stdout,
            interactive,
            fd_backed: true,
            columns: None,
            lines: VecDeque::new(),
            ended: false,
            key_queue: VecDeque::new(),
            key_pending: String::new(),
            key_leftover: Vec::new(),
            raw_saved: None,
        }
    }

    /// A session over borrowed streams (the usual test shape). Non-interactive
    /// unless `interactive` is set via [`PromptSession::with_interactive`].
    pub fn with_streams(input: &'a mut dyn BufRead, output: &'a mut dyn Write) -> Self {
        PromptSession {
            input: InputKind::Borrowed(input),
            output: OutputKind::Borrowed(output),
            interactive: false,
            fd_backed: false,
            columns: None,
            lines: VecDeque::new(),
            ended: false,
            key_queue: VecDeque::new(),
            key_pending: String::new(),
            key_leftover: Vec::new(),
            raw_saved: None,
        }
    }

    /// Mark the session interactive (key-driven prompts, raw mode where the
    /// platform supports it).
    pub fn with_interactive(mut self, interactive: bool) -> Self {
        self.interactive = interactive;
        self
    }

    /// Terminal width used by wrapped redraws. Defaults to 80 for borrowed
    /// streams and the real terminal width for the process session.
    pub fn with_columns(mut self, columns: usize) -> Self {
        self.columns = Some(columns);
        self
    }

    pub fn is_interactive(&self) -> bool {
        self.interactive
    }

    fn columns_of(&self) -> usize {
        if let Some(columns) = self.columns {
            if columns > 0 {
                return columns;
            }
        }
        match &self.output {
            OutputKind::Stdout => crate::io::terminal_columns().unwrap_or(80) as usize,
            OutputKind::Borrowed(_) => 80,
        }
    }

    fn write_out(&mut self, text: &str) -> PromptResult<()> {
        match &mut self.output {
            OutputKind::Borrowed(w) => {
                w.write_all(text.as_bytes())?;
                w.flush()?;
            }
            OutputKind::Stdout => {
                let mut lock = io::stdout().lock();
                lock.write_all(text.as_bytes())?;
                lock.flush()?;
            }
        }
        Ok(())
    }

    /// Read one line (without its terminator), returning `Err(cancelled)` at
    /// end of input. Buffered lines from earlier reads are delivered first,
    /// in order.
    fn read_line(&mut self) -> PromptResult<Option<String>> {
        if let Some(line) = self.lines.pop_front() {
            return Ok(Some(line));
        }
        if self.ended {
            return Ok(None);
        }
        let mut raw = String::new();
        let read = match &mut self.input {
            InputKind::Borrowed(reader) => reader.read_line(&mut raw)?,
            InputKind::Stdin => stdin_buffer()
                .lock()
                .expect("stdin poisoned")
                .read_line(&mut raw)?,
        };
        if read == 0 {
            self.ended = true;
            return Ok(None);
        }
        let line = raw.trim_end_matches(['\n', '\r']).to_string();
        Ok(Some(line))
    }

    /// Write `message` and read one answer line.
    pub fn question(&mut self, message: &str) -> PromptResult<String> {
        self.write_out(message)?;
        match self.read_line()? {
            Some(line) => Ok(line),
            None => Err(PromptCancelledError::new().into()),
        }
    }

    // ---- key input ----

    fn flush_pending_escape(&mut self) {
        if self.key_pending.is_empty() {
            return;
        }
        self.key_pending.clear();
        self.key_queue.push_back(Key::Escape);
    }

    /// Read one more chunk into the key queue. Returns false at end of input.
    fn fill_keys(&mut self) -> PromptResult<bool> {
        if self.ended {
            return Ok(false);
        }
        let chunk: Vec<u8> = match &mut self.input {
            InputKind::Borrowed(reader) => {
                let available = reader.fill_buf()?;
                if available.is_empty() {
                    self.ended = true;
                    self.flush_pending_escape();
                    return Ok(false);
                }
                let bytes = available.to_vec();
                let len = bytes.len();
                reader.consume(len);
                bytes
            }
            InputKind::Stdin => {
                let mut guard = stdin_buffer().lock().expect("stdin poisoned");
                if !guard.buffer().is_empty() {
                    let bytes = guard.buffer().to_vec();
                    let len = bytes.len();
                    guard.consume(len);
                    bytes
                } else if !self.key_pending.is_empty() {
                    // Give a split escape sequence a brief chance to finish
                    // before reading it as a lone Escape press.
                    if !poll_stdin(50) {
                        self.flush_pending_escape();
                        return Ok(true);
                    }
                    let available = guard.fill_buf()?;
                    if available.is_empty() {
                        self.ended = true;
                        self.flush_pending_escape();
                        return Ok(false);
                    }
                    let bytes = available.to_vec();
                    let len = bytes.len();
                    guard.consume(len);
                    bytes
                } else {
                    let available = guard.fill_buf()?;
                    if available.is_empty() {
                        self.ended = true;
                        self.flush_pending_escape();
                        return Ok(false);
                    }
                    let bytes = available.to_vec();
                    let len = bytes.len();
                    guard.consume(len);
                    bytes
                }
            }
        };

        // Decode UTF-8 incrementally: combine with leftover partial bytes.
        let mut bytes = std::mem::take(&mut self.key_leftover);
        bytes.extend_from_slice(&chunk);
        let text = decode_utf8_partial(&bytes, &mut self.key_leftover);
        let combined = format!("{}{}", self.key_pending, text);
        let (keys, rest) = parse_keys(&combined);
        self.key_pending = rest;
        self.key_queue.extend(keys);
        Ok(true)
    }

    /// Next keypress, or `None` at end of input.
    pub fn next_key(&mut self) -> PromptResult<Option<Key>> {
        loop {
            if let Some(key) = self.key_queue.pop_front() {
                return Ok(Some(key));
            }
            if self.ended {
                return Ok(None);
            }
            if !self.fill_keys()? {
                if let Some(key) = self.key_queue.pop_front() {
                    return Ok(Some(key));
                }
                return Ok(None);
            }
        }
    }

    fn enable_raw(&mut self) {
        if self.raw_saved.is_some() || !self.fd_backed {
            return;
        }
        self.raw_saved = raw_mode_enable();
    }

    fn disable_raw(&mut self) {
        if let Some(saved) = self.raw_saved.take() {
            raw_mode_restore(&saved);
        }
    }

    // ---- screen helpers ----

    fn clear_lines(&mut self, lines: usize) -> PromptResult<()> {
        if lines > 0 {
            self.write_out(&format!("\u{1b}[{lines}A\r\u{1b}[J"))?;
        }
        Ok(())
    }

    fn render_rows(&mut self, rows: &[String]) -> PromptResult<usize> {
        let columns = self.columns_of();
        let mut lines: Vec<String> = Vec::new();
        for row in rows {
            lines.extend(wrap_text(row, columns));
        }
        self.write_out(&format!("{}\n", lines.join("\n")))?;
        Ok(lines.len())
    }

    fn finish_list(&mut self, drawn: usize, summary: &str) -> PromptResult<()> {
        self.clear_lines(drawn)?;
        self.write_out(&format!("{summary}\n"))
    }
}

impl Default for PromptSession<'_> {
    fn default() -> Self {
        PromptSession::new()
    }
}

impl Drop for PromptSession<'_> {
    fn drop(&mut self) {
        self.disable_raw();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn parser_preserves_trailing_escape_and_decodes_control_keys() {
        let (keys, pending) = parse_keys("\u{1b}[A\u{3}");
        assert_eq!(keys, vec![Key::Up, Key::Cancel]);
        assert_eq!(pending, "");

        let (keys, pending) = parse_keys("\u{1b}");
        assert!(keys.is_empty());
        assert_eq!(pending, "\u{1b}");
    }

    #[test]
    fn successive_line_prompts_keep_buffered_answers() {
        let mut input = Cursor::new(b"first\nsecond\n".to_vec());
        let mut output = Vec::new();
        let mut session = PromptSession::with_streams(&mut input, &mut output);

        assert_eq!(
            session.text("First: ", &TextOptions::default()).unwrap(),
            "first"
        );
        assert_eq!(
            session.text("Second: ", &TextOptions::default()).unwrap(),
            "second"
        );
    }

    #[test]
    fn edit_moves_and_deletes_by_grapheme() {
        let state = start_edit("a界b");
        let state = apply_edit(&state, &Key::Left);
        assert_eq!(state.cursor, "a界".len());
        let state = apply_edit(&state, &Key::Backspace);
        assert_eq!(state.value, "ab");
        assert_eq!(state.cursor, 1);
    }

    #[test]
    fn piped_select_and_checkbox_parse_numbered_answers() {
        let mut input = Cursor::new(b"2\n1,3\n".to_vec());
        let mut output = Vec::new();
        let mut session = PromptSession::with_streams(&mut input, &mut output);

        assert_eq!(
            session
                .select("Pick", &["one", "two"], &SelectOptions::default())
                .unwrap(),
            "two"
        );
        assert_eq!(
            session
                .checkbox(
                    "Pick",
                    &["one", "two", "three"],
                    &CheckboxOptions::default()
                )
                .unwrap(),
            vec!["one", "three"]
        );
    }
}
