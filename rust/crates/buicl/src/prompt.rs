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

use std::collections::{HashSet, VecDeque};
use std::fmt;
use std::io::{self, BufRead, IsTerminal, Write};
use std::sync::{Arc, Mutex, OnceLock};

use crate::width::wrap_text;

// --------------------------------------------------------------- errors

/// Raised when input ends or the user interrupts a prompt.
#[derive(Debug, Clone)]
pub struct PromptCancelledError {
    message: String,
}

impl PromptCancelledError {
    pub fn new() -> Self {
        PromptCancelledError {
            message: "prompt cancelled".to_string(),
        }
    }

    pub fn with_message(message: impl Into<String>) -> Self {
        PromptCancelledError {
            message: message.into(),
        }
    }
}

impl Default for PromptCancelledError {
    fn default() -> Self {
        PromptCancelledError::new()
    }
}

impl fmt::Display for PromptCancelledError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for PromptCancelledError {}

/// Any prompt failure: cancellation, invalid arguments, or IO/editor errors.
#[derive(Debug, Clone)]
pub enum PromptError {
    Cancelled(PromptCancelledError),
    /// Invalid prompt configuration (the TS `RangeError` cases).
    InvalidArgument(String),
    Other(String),
}

impl PromptError {
    pub fn invalid(message: impl Into<String>) -> Self {
        PromptError::InvalidArgument(message.into())
    }
}

impl fmt::Display for PromptError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            PromptError::Cancelled(e) => write!(f, "{e}"),
            PromptError::InvalidArgument(m) => f.write_str(m),
            PromptError::Other(m) => f.write_str(m),
        }
    }
}

impl std::error::Error for PromptError {}

impl From<PromptCancelledError> for PromptError {
    fn from(e: PromptCancelledError) -> Self {
        PromptError::Cancelled(e)
    }
}

impl From<io::Error> for PromptError {
    fn from(e: io::Error) -> Self {
        PromptError::Other(e.to_string())
    }
}

pub type PromptResult<T> = Result<T, PromptError>;

// --------------------------------------------------------------- keys

/// A control key that editors and list prompts bind to an action.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ControlKey {
    A,
    E,
    U,
    W,
    K,
    D,
}

/// One keypress, with escape sequences already decoded.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Key {
    Up,
    Down,
    Left,
    Right,
    Home,
    End,
    PageUp,
    PageDown,
    Delete,
    Escape,
    Enter,
    Newline,
    Space,
    Tab,
    Backspace,
    Cancel,
    Control(ControlKey),
    Char(char),
}

fn sequence_key(code: char, params: &str) -> Option<Key> {
    Some(match code {
        'A' => Key::Up,
        'B' => Key::Down,
        'C' => Key::Right,
        'D' => Key::Left,
        'H' => Key::Home,
        'F' => Key::End,
        'Z' => Key::Tab,
        '~' => {
            let first = params.split(';').next().unwrap_or("");
            match first {
                "1" | "7" => Key::Home,
                "4" | "8" => Key::End,
                "3" => Key::Delete,
                "5" => Key::PageUp,
                "6" => Key::PageDown,
                _ => return None,
            }
        }
        _ => return None,
    })
}

/// Split complete keys off a buffer, keeping an incomplete escape sequence
/// for the next chunk. A trailing ESC stays pending (it may be a split CSI).
pub fn parse_keys(buffer: &str) -> (Vec<Key>, String) {
    let mut keys = Vec::new();
    let mut index = 0usize; // byte index

    while index < buffer.len() {
        let rest = &buffer[index..];

        if let Some(after) = rest.strip_prefix("\u{1b}[") {
            // CSI: ESC [ parameters final [A-Za-z~]
            let mut end = None;
            for (i, ch) in after.char_indices() {
                let is_final = ch.is_ascii_alphabetic() || ch == '~';
                let is_param = matches!(ch, '0'..='9' | ';' | ':' | '<' | '=' | '>' | '?');
                if is_final {
                    end = Some(i + ch.len_utf8());
                    break;
                }
                if !is_param {
                    break;
                }
            }
            let Some(consumed) = end else { break };
            let params = &after[..consumed - 1];
            let code = after[consumed - 1..].chars().next().unwrap_or('\0');
            if let Some(key) = sequence_key(code, params) {
                keys.push(key);
            }
            index += 2 + consumed;
            continue;
        }

        if let Some(after) = rest.strip_prefix("\u{1b}O") {
            let Some(code) = after.chars().next().filter(|c| c.is_ascii_alphabetic()) else {
                break;
            };
            if let Some(key) = sequence_key(code, "") {
                keys.push(key);
            }
            index += 2 + code.len_utf8();
            continue;
        }

        let Some(character) = rest.chars().next() else {
            break;
        };
        if character == '\u{1b}' && rest.chars().count() == 1 {
            break;
        }
        index += character.len_utf8();
        // As an Alt prefix the ESC is dropped and the next character is read
        // normally.
        if character == '\u{1b}' {
            continue;
        }

        let control = match character {
            '\u{1}' => Some(ControlKey::A),
            '\u{4}' => Some(ControlKey::D),
            '\u{5}' => Some(ControlKey::E),
            '\u{b}' => Some(ControlKey::K),
            '\u{15}' => Some(ControlKey::U),
            '\u{17}' => Some(ControlKey::W),
            _ => None,
        };
        if character == '\u{3}' {
            keys.push(Key::Cancel);
        } else if let Some(control) = control {
            keys.push(Key::Control(control));
        } else if character == '\r' {
            keys.push(Key::Enter);
        } else if character == '\n' {
            keys.push(Key::Newline);
        } else if character == ' ' {
            keys.push(Key::Space);
        } else if character == '\t' {
            keys.push(Key::Tab);
        } else if character == '\u{7f}' || character == '\u{8}' {
            keys.push(Key::Backspace);
        } else if (character as u32) >= 0x20 {
            keys.push(Key::Char(character));
        }
    }

    (keys, buffer[index..].to_string())
}

/// A key that aborts the prompt.
pub fn is_cancel(key: &Key) -> bool {
    matches!(key, Key::Cancel | Key::Escape) || matches!(key, Key::Control(ControlKey::D))
}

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

/// Decode as much UTF-8 as is complete; the incomplete tail (if any) goes
/// into `leftover`. Invalid bytes become U+FFFD, like Node's StringDecoder.
fn decode_utf8_partial(bytes: &[u8], leftover: &mut Vec<u8>) -> String {
    match std::str::from_utf8(bytes) {
        Ok(text) => {
            leftover.clear();
            text.to_string()
        }
        Err(error) => {
            let valid_up_to = error.valid_up_to();
            let mut out = String::from_utf8_lossy(&bytes[..valid_up_to]).into_owned();
            match error.error_len() {
                None => {
                    leftover.clear();
                    leftover.extend_from_slice(&bytes[valid_up_to..]);
                }
                Some(_) => {
                    out.push_str(&decode_utf8_lossy_tail(&bytes[valid_up_to..]));
                    leftover.clear();
                }
            }
            out
        }
    }
}

fn decode_utf8_lossy_tail(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).into_owned()
}

/// Poll fd 0 for readability (`poll` with a millisecond timeout).
#[cfg(unix)]
fn poll_stdin(timeout_ms: i32) -> bool {
    #[repr(C)]
    struct PollFd {
        fd: i32,
        events: i16,
        revents: i16,
    }
    extern "C" {
        fn poll(fds: *mut PollFd, nfds: u64, timeout: i32) -> i32;
    }
    let mut pfd = PollFd {
        fd: 0,
        events: 1,
        revents: 0,
    };
    let rc = unsafe { poll(&mut pfd, 1, timeout_ms) };
    rc > 0 && pfd.revents & 1 != 0
}

#[cfg(not(unix))]
fn poll_stdin(_timeout_ms: i32) -> bool {
    false
}

// --------------------------------------------------------------- raw mode

struct RawGuard {
    #[cfg(unix)]
    saved: [u8; 256],
}

/// Save fd 0 termios and switch to raw mode. The broad byte buffer absorbs
/// either the Linux or macOS `struct termios`; the flag words share their
/// layout (iflag, oflag, cflag, lflag), and VMIN/VTIME indices are per-OS.
#[cfg(unix)]
fn raw_mode_enable() -> Option<RawGuard> {
    extern "C" {
        fn tcgetattr(fd: i32, termios: *mut u8) -> i32;
        fn tcsetattr(fd: i32, action: i32, termios: *const u8) -> i32;
    }
    let mut saved = [0u8; 256];
    if unsafe { tcgetattr(0, saved.as_mut_ptr()) } != 0 {
        return None;
    }
    let mut raw = saved;
    let read_u32 =
        |buf: &[u8; 256], off: usize| u32::from_ne_bytes(buf[off..off + 4].try_into().unwrap());
    let write_u32 = |buf: &mut [u8; 256], off: usize, value: u32| {
        buf[off..off + 4].copy_from_slice(&value.to_ne_bytes());
    };

    #[cfg(target_os = "linux")]
    let (brkint, icrnl, inpck, istrip, ixon, opost, cs8, echo, icanon, iexten, isig, vmin, vtime) = (
        0x0002u32, 0x0100u32, 0x0010u32, 0x0020u32, 0x0400u32, 0x0001u32, 0x0030u32, 0x0008u32,
        0x0002u32, 0x8000u32, 0x0001u32, 6usize, 5usize,
    );
    #[cfg(target_os = "macos")]
    let (brkint, icrnl, inpck, istrip, ixon, opost, cs8, echo, icanon, iexten, isig, vmin, vtime) = (
        0x0002u32, 0x0100u32, 0x0010u32, 0x0020u32, 0x0400u32, 0x0001u32, 0x0030u32, 0x0008u32,
        0x0002u32, 0x8000u32, 0x0001u32, 8usize, 9usize,
    );
    #[cfg(not(any(target_os = "linux", target_os = "macos")))]
    let (brkint, icrnl, inpck, istrip, ixon, opost, cs8, echo, icanon, iexten, isig, vmin, vtime) = (
        0x0002u32, 0x0100u32, 0x0010u32, 0x0020u32, 0x0400u32, 0x0001u32, 0x0030u32, 0x0008u32,
        0x0002u32, 0x8000u32, 0x0001u32, 6usize, 5usize,
    );

    let iflag = read_u32(&raw, 0);
    write_u32(
        &mut raw,
        0,
        iflag & !(brkint | icrnl | inpck | istrip | ixon),
    );
    let oflag = read_u32(&raw, 4);
    write_u32(&mut raw, 4, oflag & !opost);
    let cflag = read_u32(&raw, 8);
    write_u32(&mut raw, 8, cflag | cs8);
    let lflag = read_u32(&raw, 12);
    write_u32(&mut raw, 12, lflag & !(echo | icanon | iexten | isig));
    // c_cc starts after the four flag words and the line-discipline byte.
    let cc = 17usize;
    if cc + vmin < raw.len() {
        raw[cc + vmin] = 1;
    }
    if cc + vtime < raw.len() {
        raw[cc + vtime] = 0;
    }
    if unsafe { tcsetattr(0, 0, raw.as_ptr()) } != 0 {
        return None;
    }
    Some(RawGuard { saved })
}

#[cfg(not(unix))]
fn raw_mode_enable() -> Option<RawGuard> {
    None
}

#[cfg(unix)]
fn raw_mode_restore(guard: &RawGuard) {
    extern "C" {
        fn tcsetattr(fd: i32, action: i32, termios: *const u8) -> i32;
    }
    unsafe {
        tcsetattr(0, 0, guard.saved.as_ptr());
    }
}

#[cfg(not(unix))]
fn raw_mode_restore(_guard: &RawGuard) {}

// --------------------------------------------------------------- navigation

fn is_cancel_key(key: &Key) -> bool {
    is_cancel(key)
}

fn move_index(
    index: usize,
    delta: i64,
    count: usize,
    enabled: &dyn Fn(usize) -> bool,
    loop_: bool,
) -> usize {
    let mut at = index as i64;
    for _ in 0..count {
        at += delta;
        if at < 0 {
            if !loop_ {
                return index;
            }
            at = count as i64 - 1;
        } else if at >= count as i64 {
            if !loop_ {
                return index;
            }
            at = 0;
        }
        if enabled(at as usize) {
            return at as usize;
        }
    }
    index
}

fn edge_index(count: usize, enabled: &dyn Fn(usize) -> bool, from_end: bool) -> usize {
    if from_end {
        for at in (0..count).rev() {
            if enabled(at) {
                return at;
            }
        }
    } else {
        for at in 0..count {
            if enabled(at) {
                return at;
            }
        }
    }
    0
}

fn navigate_index(
    key: &Key,
    index: usize,
    count: usize,
    page: usize,
    enabled: &dyn Fn(usize) -> bool,
    loop_: bool,
) -> Option<usize> {
    Some(match key {
        Key::Up => move_index(index, -1, count, enabled, loop_),
        Key::Down => move_index(index, 1, count, enabled, loop_),
        Key::PageUp => move_index(index, -(page as i64), count, enabled, loop_),
        Key::PageDown => move_index(index, page as i64, count, enabled, loop_),
        Key::Home => edge_index(count, enabled, false),
        Key::End => edge_index(count, enabled, true),
        Key::Char('k') => move_index(index, -1, count, enabled, loop_),
        Key::Char('j') => move_index(index, 1, count, enabled, loop_),
        Key::Char('g') => edge_index(count, enabled, false),
        Key::Char('G') => edge_index(count, enabled, true),
        _ => return None,
    })
}

fn window_start(index: usize, total: usize, limit: usize) -> usize {
    let centered = (index as i64 - (limit / 2) as i64).max(0);
    let latest = total.saturating_sub(limit) as i64;
    centered.min(latest).max(0) as usize
}

// --------------------------------------------------------------- line prompts

/// Options for `text`.
#[derive(Default)]
pub struct TextOptions {
    pub default: Option<String>,
    /// Return an error message to reject the value and ask again.
    pub validate: Option<Arc<dyn Fn(&str) -> Option<String> + Send + Sync>>,
}

impl TextOptions {
    pub fn new() -> Self {
        TextOptions::default()
    }
    pub fn default_value(mut self, value: impl Into<String>) -> Self {
        self.default = Some(value.into());
        self
    }
    pub fn validate<F>(mut self, validate: F) -> Self
    where
        F: Fn(&str) -> Option<String> + Send + Sync + 'static,
    {
        self.validate = Some(Arc::new(validate));
        self
    }
}

/// Options for `confirm`.
#[derive(Default)]
pub struct ConfirmOptions {
    pub default: Option<bool>,
}

impl ConfirmOptions {
    pub fn new() -> Self {
        ConfirmOptions::default()
    }
    pub fn default_value(mut self, value: bool) -> Self {
        self.default = Some(value);
        self
    }
}

/// Options for `multiline`.
#[derive(Default)]
pub struct MultilineOptions {
    /// Line that finishes the input. Defaults to `.`.
    pub end: Option<String>,
    pub default: Option<String>,
}

impl MultilineOptions {
    pub fn new() -> Self {
        MultilineOptions::default()
    }
    pub fn end(mut self, end: impl Into<String>) -> Self {
        self.end = Some(end.into());
        self
    }
    pub fn default_value(mut self, value: impl Into<String>) -> Self {
        self.default = Some(value.into());
        self
    }
}

/// A calendar date (`YYYY-MM-DD`), validated on construction.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub struct DateValue {
    pub year: i32,
    pub month: u32,
    pub day: u32,
}

fn is_leap(year: i32) -> bool {
    (year % 4 == 0 && year % 100 != 0) || year % 400 == 0
}

fn days_in_month(year: i32, month: u32) -> u32 {
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => {
            if is_leap(year) {
                29
            } else {
                28
            }
        }
        _ => 0,
    }
}

impl DateValue {
    /// `None` for dates that would roll over (e.g. Feb 31).
    pub fn new(year: i32, month: u32, day: u32) -> Option<Self> {
        if day < 1 || day > days_in_month(year, month) {
            return None;
        }
        Some(DateValue { year, month, day })
    }

    /// `YYYY-MM-DD`.
    pub fn format(&self) -> String {
        format!("{:04}-{:02}-{:02}", self.year, self.month, self.day)
    }

    fn parse(text: &str) -> Option<Self> {
        let bytes = text.as_bytes();
        if bytes.len() != 10 || bytes[4] != b'-' || bytes[7] != b'-' {
            return None;
        }
        let digits =
            |range: std::ops::Range<usize>| -> Option<u32> { text.get(range)?.parse().ok() };
        let year = digits(0..4)? as i32;
        let month = digits(5..7)?;
        let day = digits(8..10)?;
        DateValue::new(year, month, day)
    }
}

impl fmt::Display for DateValue {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.format())
    }
}

/// Options for `date`.
#[derive(Default)]
pub struct DateOptions {
    pub default: Option<DateValue>,
    pub min: Option<DateValue>,
    pub max: Option<DateValue>,
    pub validate: Option<Arc<dyn Fn(&DateValue) -> Option<String> + Send + Sync>>,
}

impl DateOptions {
    pub fn new() -> Self {
        DateOptions::default()
    }
    pub fn default_value(mut self, value: DateValue) -> Self {
        self.default = Some(value);
        self
    }
    pub fn min(mut self, value: DateValue) -> Self {
        self.min = Some(value);
        self
    }
    pub fn max(mut self, value: DateValue) -> Self {
        self.max = Some(value);
        self
    }
    pub fn validate<F>(mut self, validate: F) -> Self
    where
        F: Fn(&DateValue) -> Option<String> + Send + Sync + 'static,
    {
        self.validate = Some(Arc::new(validate));
        self
    }
}

/// Options for `number`.
#[derive(Default)]
pub struct NumberOptions {
    pub default: Option<f64>,
    pub min: Option<f64>,
    pub max: Option<f64>,
    /// Require a whole number. Defaults to true.
    pub integer: Option<bool>,
    pub validate: Option<Arc<dyn Fn(f64) -> Option<String> + Send + Sync>>,
}

impl NumberOptions {
    pub fn new() -> Self {
        NumberOptions::default()
    }
    pub fn default_value(mut self, value: f64) -> Self {
        self.default = Some(value);
        self
    }
    pub fn min(mut self, value: f64) -> Self {
        self.min = Some(value);
        self
    }
    pub fn max(mut self, value: f64) -> Self {
        self.max = Some(value);
        self
    }
    pub fn integer(mut self, integer: bool) -> Self {
        self.integer = Some(integer);
        self
    }
    pub fn validate<F>(mut self, validate: F) -> Self
    where
        F: Fn(f64) -> Option<String> + Send + Sync + 'static,
    {
        self.validate = Some(Arc::new(validate));
        self
    }
}

/// Plain decimal notation: no hex/binary literals and no `Infinity`.
fn is_decimal(text: &str) -> bool {
    let mut chars = text.chars().peekable();
    if matches!(chars.peek(), Some('+' | '-')) {
        chars.next();
    }
    let mut int_digits = 0;
    while matches!(chars.peek(), Some(c) if c.is_ascii_digit()) {
        chars.next();
        int_digits += 1;
    }
    let mut frac_digits = 0;
    let mut seen_dot = false;
    if chars.peek() == Some(&'.') {
        seen_dot = true;
        chars.next();
        while matches!(chars.peek(), Some(c) if c.is_ascii_digit()) {
            chars.next();
            frac_digits += 1;
        }
    }
    if int_digits == 0 && (!seen_dot || frac_digits == 0) {
        return false;
    }
    if matches!(chars.peek(), Some('e' | 'E')) {
        chars.next();
        if matches!(chars.peek(), Some('+' | '-')) {
            chars.next();
        }
        let mut exp_digits = 0;
        while matches!(chars.peek(), Some(c) if c.is_ascii_digit()) {
            chars.next();
            exp_digits += 1;
        }
        if exp_digits == 0 {
            return false;
        }
    }
    chars.next().is_none()
}

impl<'a> PromptSession<'a> {
    /// Ask for text, optionally displaying a default and retrying rejected values.
    pub fn text(&mut self, message: &str, options: &TextOptions) -> PromptResult<String> {
        let suffix = match &options.default {
            None => ": ".to_string(),
            Some(default) => format!(" ({default}): "),
        };
        loop {
            let answer = self.question(&format!("{message}{suffix}"))?;
            let value = if answer.is_empty() {
                options.default.clone().unwrap_or(answer)
            } else {
                answer
            };
            let problem = options
                .validate
                .as_ref()
                .and_then(|validate| validate(&value));
            match problem {
                None => return Ok(value),
                Some(problem) => self.write_out(&format!("{problem}\n"))?,
            }
        }
    }

    /// Ask a yes/no question. Empty input uses the default, which is false by default.
    pub fn confirm(&mut self, message: &str, options: &ConfirmOptions) -> PromptResult<bool> {
        let default_value = options.default.unwrap_or(false);
        let hint = if default_value { "Y/n" } else { "y/N" };

        if !self.interactive {
            loop {
                let answer = self
                    .question(&format!("{message} [{hint}] "))?
                    .trim()
                    .to_lowercase();
                if answer.is_empty() {
                    return Ok(default_value);
                }
                if answer == "y" || answer == "yes" {
                    return Ok(true);
                }
                if answer == "n" || answer == "no" {
                    return Ok(false);
                }
                self.write_out("Please answer yes or no.\n")?;
            }
        }

        let drawn = self.render_rows(&[format!("{message} [{hint}]")])?;
        self.enable_raw();
        loop {
            let key = match self.next_key() {
                Ok(Some(key)) => key,
                Ok(None) => {
                    self.disable_raw();
                    self.finish_list(drawn, &format!("{message} (cancelled)"))?;
                    return Err(PromptCancelledError::new().into());
                }
                Err(error) => {
                    self.disable_raw();
                    return Err(error);
                }
            };
            if is_cancel_key(&key) {
                self.disable_raw();
                self.finish_list(drawn, &format!("{message} (cancelled)"))?;
                return Err(PromptCancelledError::new().into());
            }
            let answer = match &key {
                Key::Enter => Some(default_value),
                Key::Char(ch) => match ch.to_lowercase().next() {
                    Some('y') => Some(true),
                    Some('n') => Some(false),
                    _ => None,
                },
                _ => None,
            };
            let Some(answer) = answer else { continue };
            self.disable_raw();
            self.finish_list(
                drawn,
                &format!("{message} {}", if answer { "yes" } else { "no" }),
            )?;
            return Ok(answer);
        }
    }

    /// Read several lines until the terminator line or end of input.
    ///
    /// End of input after at least one line finishes the value instead of
    /// cancelling, so `printf 'a\nb\n'` works.
    pub fn multiline(&mut self, message: &str, options: &MultilineOptions) -> PromptResult<String> {
        let end = options.end.as_deref().unwrap_or(".");
        let mut lines: Vec<String> = Vec::new();
        self.write_out(&format!("{message} (finish with '{end}')\n"))?;
        loop {
            let line = match self.question("") {
                Ok(line) => line,
                Err(PromptError::Cancelled(_)) if !lines.is_empty() => break,
                Err(error) => return Err(error),
            };
            if line == end {
                break;
            }
            lines.push(line);
        }
        let value = lines.join("\n");
        if value.is_empty() {
            if let Some(default) = &options.default {
                return Ok(default.clone());
            }
        }
        Ok(value)
    }

    /// Ask for a date as `YYYY-MM-DD`, retrying invalid and out-of-range values.
    pub fn date(&mut self, message: &str, options: &DateOptions) -> PromptResult<DateValue> {
        let suffix = match &options.default {
            None => ": ".to_string(),
            Some(default) => format!(" ({}): ", default.format()),
        };
        loop {
            let answer = self
                .question(&format!("{message}{suffix}"))?
                .trim()
                .to_string();
            let raw = if answer.is_empty() {
                match &options.default {
                    Some(default) => default.format(),
                    None => answer.clone(),
                }
            } else {
                answer
            };
            let Some(value) = DateValue::parse(&raw) else {
                self.write_out("Enter a date as YYYY-MM-DD.\n")?;
                continue;
            };
            if let Some(min) = &options.min {
                if value < *min {
                    self.write_out(&format!("Enter a date on or after {}.\n", min.format()))?;
                    continue;
                }
            }
            if let Some(max) = &options.max {
                if value > *max {
                    self.write_out(&format!("Enter a date on or before {}.\n", max.format()))?;
                    continue;
                }
            }
            let problem = options
                .validate
                .as_ref()
                .and_then(|validate| validate(&value));
            match problem {
                None => return Ok(value),
                Some(problem) => self.write_out(&format!("{problem}\n"))?,
            }
        }
    }

    /// Ask for a number, retrying non-numeric, out-of-range and rejected values.
    pub fn number(&mut self, message: &str, options: &NumberOptions) -> PromptResult<f64> {
        let integer = options.integer.unwrap_or(true);
        let suffix = match &options.default {
            None => ": ".to_string(),
            Some(default) => format!(" ({}): ", crate::util::js_format_number(*default)),
        };
        loop {
            let answer = self
                .question(&format!("{message}{suffix}"))?
                .trim()
                .to_string();
            let use_default = answer.is_empty() && options.default.is_some();
            if !use_default && !is_decimal(&answer) {
                self.write_out("Please enter a number.\n")?;
                continue;
            }
            let value = if use_default {
                options.default.unwrap()
            } else {
                answer.parse::<f64>().unwrap_or(f64::NAN)
            };
            if !value.is_finite() {
                self.write_out("Please enter a number.\n")?;
                continue;
            }
            if integer && value.fract() != 0.0 {
                self.write_out("Please enter an integer.\n")?;
                continue;
            }
            if let Some(min) = options.min {
                if value < min {
                    self.write_out(&format!(
                        "Enter a number greater than or equal to {}.\n",
                        crate::util::js_format_number(min)
                    ))?;
                    continue;
                }
            }
            if let Some(max) = options.max {
                if value > max {
                    self.write_out(&format!(
                        "Enter a number less than or equal to {}.\n",
                        crate::util::js_format_number(max)
                    ))?;
                    continue;
                }
            }
            let problem = options
                .validate
                .as_ref()
                .and_then(|validate| validate(value));
            match problem {
                None => return Ok(value),
                Some(problem) => self.write_out(&format!("{problem}\n"))?,
            }
        }
    }
}

/// Options for `password`.
#[derive(Default)]
pub struct PasswordOptions {
    /// Character echoed while typing on a TTY. Defaults to `"*"`.
    pub mask: Option<String>,
    pub validate: Option<Arc<dyn Fn(&str) -> Option<String> + Send + Sync>>,
}

impl PasswordOptions {
    pub fn new() -> Self {
        PasswordOptions::default()
    }
    pub fn mask(mut self, mask: impl Into<String>) -> Self {
        self.mask = Some(mask.into());
        self
    }
    pub fn validate<F>(mut self, validate: F) -> Self
    where
        F: Fn(&str) -> Option<String> + Send + Sync + 'static,
    {
        self.validate = Some(Arc::new(validate));
        self
    }
}

impl<'a> PromptSession<'a> {
    /// Ask for a secret. On an interactive session the input is hidden
    /// behind `mask`; otherwise it falls back to a plain line read.
    pub fn password(&mut self, message: &str, options: &PasswordOptions) -> PromptResult<String> {
        loop {
            let value = if self.interactive {
                self.read_secret(message, options.mask.as_deref().unwrap_or("*"))?
            } else {
                self.question(message)?
            };
            let problem = options
                .validate
                .as_ref()
                .and_then(|validate| validate(&value));
            match problem {
                None => return Ok(value),
                Some(problem) => self.write_out(&format!("{problem}\n"))?,
            }
        }
    }

    fn read_secret(&mut self, message: &str, mask: &str) -> PromptResult<String> {
        self.write_out(message)?;
        let mut value = String::new();
        self.enable_raw();
        loop {
            let key = match self.next_key() {
                Ok(Some(key)) => key,
                Ok(None) => {
                    self.disable_raw();
                    return Err(PromptCancelledError::new().into());
                }
                Err(error) => {
                    self.disable_raw();
                    return Err(error);
                }
            };
            match key {
                Key::Enter => {
                    self.disable_raw();
                    self.write_out("\n")?;
                    return Ok(value);
                }
                Key::Cancel | Key::Control(ControlKey::D) => {
                    self.disable_raw();
                    self.write_out("\n")?;
                    return Err(PromptCancelledError::new().into());
                }
                Key::Backspace => {
                    if !value.is_empty() {
                        value.pop();
                        self.write_out("\u{8} \u{8}")?;
                    }
                }
                Key::Control(ControlKey::U) => {
                    let count = value.chars().count();
                    self.write_out(&"\u{8} \u{8}".repeat(count))?;
                    value.clear();
                }
                Key::Char(ch) => {
                    value.push(ch);
                    self.write_out(mask)?;
                }
                Key::Space => {
                    value.push(' ');
                    self.write_out(mask)?;
                }
                _ => {}
            }
        }
    }
}

// --------------------------------------------------------------- editing

/// Text plus a byte cursor that always sits on a grapheme boundary.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EditState {
    pub value: String,
    pub cursor: usize,
}

fn grapheme_boundaries(value: &str) -> Vec<usize> {
    let mut offsets = vec![0usize];
    let mut at = 0usize;
    for cluster in crate::width::grapheme_clusters(value) {
        at += cluster.len();
        offsets.push(at);
    }
    offsets
}

fn previous_boundary(value: &str, cursor: usize) -> usize {
    let mut at = 0;
    for offset in grapheme_boundaries(value) {
        if offset >= cursor {
            break;
        }
        at = offset;
    }
    at
}

fn next_boundary(value: &str, cursor: usize) -> usize {
    for offset in grapheme_boundaries(value) {
        if offset > cursor {
            return offset;
        }
    }
    cursor
}

/// Start of the word before `cursor`, skipping trailing whitespace first.
/// Mirrors the TypeScript `wordStart`: walk back over whitespace, then back
/// over the word, stopping at either boundary.
fn word_start(value: &str, cursor: usize) -> usize {
    let mut at = cursor.min(value.len());
    while at > 0 && !value.is_char_boundary(at) {
        at -= 1;
    }
    while at > 0 {
        let Some(ch) = value[..at].chars().next_back() else {
            break;
        };
        if !ch.is_whitespace() {
            break;
        }
        at -= ch.len_utf8();
    }
    while at > 0 {
        let Some(ch) = value[..at].chars().next_back() else {
            break;
        };
        if ch.is_whitespace() {
            break;
        }
        at -= ch.len_utf8();
    }
    at
}

/// Edit state with the cursor at the end of `value`.
pub fn start_edit(value: &str) -> EditState {
    EditState {
        value: value.to_string(),
        cursor: value.len(),
    }
}

/// Apply one keypress to `state`; keys the editor does not handle leave it unchanged.
pub fn apply_edit(state: &EditState, key: &Key) -> EditState {
    let value = &state.value;
    let cursor = state.cursor.min(value.len());
    let before = &value[..cursor];
    let after = &value[cursor..];
    match key {
        Key::Char(ch) => EditState {
            value: format!("{before}{ch}{after}"),
            cursor: cursor + ch.len_utf8(),
        },
        Key::Space => EditState {
            value: format!("{before} {after}"),
            cursor: cursor + 1,
        },
        Key::Backspace => {
            let at = previous_boundary(value, cursor);
            if at == cursor {
                state.clone()
            } else {
                EditState {
                    value: format!("{}{after}", &value[..at]),
                    cursor: at,
                }
            }
        }
        Key::Delete => {
            let at = next_boundary(value, cursor);
            if at == cursor {
                state.clone()
            } else {
                EditState {
                    value: format!("{before}{}", &value[at..]),
                    cursor,
                }
            }
        }
        Key::Left => {
            let at = previous_boundary(value, cursor);
            if at == cursor {
                state.clone()
            } else {
                EditState {
                    value: value.clone(),
                    cursor: at,
                }
            }
        }
        Key::Right => {
            let at = next_boundary(value, cursor);
            if at == cursor {
                state.clone()
            } else {
                EditState {
                    value: value.clone(),
                    cursor: at,
                }
            }
        }
        Key::Home => {
            if cursor == 0 {
                state.clone()
            } else {
                EditState {
                    value: value.clone(),
                    cursor: 0,
                }
            }
        }
        Key::End => {
            if cursor == value.len() {
                state.clone()
            } else {
                EditState {
                    value: value.clone(),
                    cursor: value.len(),
                }
            }
        }
        Key::Control(ControlKey::A) => EditState {
            value: value.clone(),
            cursor: 0,
        },
        Key::Control(ControlKey::E) => EditState {
            value: value.clone(),
            cursor: value.len(),
        },
        Key::Control(ControlKey::U) => EditState {
            value: after.to_string(),
            cursor: 0,
        },
        Key::Control(ControlKey::K) => EditState {
            value: before.to_string(),
            cursor,
        },
        Key::Control(ControlKey::W) => {
            let at = word_start(value, cursor);
            EditState {
                value: format!("{}{after}", &value[..at]),
                cursor: at,
            }
        }
        _ => state.clone(),
    }
}

/// `value` with a cursor marker at `cursor`, for redrawn list prompts.
pub fn render_edit(state: &EditState) -> String {
    let cursor = state.cursor.min(state.value.len());
    format!("{}▏{}", &state.value[..cursor], &state.value[cursor..])
}

// --------------------------------------------------------------- filter list

/// Behaviour of the interactive filter list.
pub struct FilterListConfig {
    pub message: String,
    /// Maximum matches drawn at once.
    pub limit: usize,
    pub matches: Arc<dyn Fn(&str) -> Vec<String> + Send + Sync>,
    /// Hint drawn when nothing matches; return `None` to hide it.
    pub empty_hint: Option<Arc<dyn Fn(&str) -> Option<String> + Send + Sync>>,
    /// Called on Enter with the query and the highlighted match.
    /// Return the answer to accept, or `None` to stay in the list.
    pub accept: Arc<dyn Fn(&str, Option<&str>) -> Option<String> + Send + Sync>,
    /// Called on Tab; return the query to complete to, or `None` to keep it.
    pub complete: Option<Arc<dyn Fn(Option<&str>, &[String]) -> Option<String> + Send + Sync>>,
}

impl<'a> PromptSession<'a> {
    fn draw_choices(
        &mut self,
        message: &str,
        choices: &[String],
        index: usize,
        limit: usize,
        decorate: &dyn Fn(&str, usize) -> String,
        extra: &[String],
    ) -> PromptResult<usize> {
        let start = window_start(index, choices.len(), limit);
        let mut rows: Vec<String> = vec![message.to_string()];
        for (at, choice) in choices.iter().enumerate().skip(start).take(limit) {
            let prefix = if at == index { "❯" } else { " " };
            rows.push(format!("{prefix} {}", decorate(choice, at)));
        }
        if choices.len() > limit {
            rows.push(format!("  … {} more", choices.len() - limit));
        }
        rows.extend(extra.iter().cloned());
        self.render_rows(&rows)
    }

    fn cancel_list(&mut self, drawn: usize, message: &str) -> PromptResult<PromptError> {
        self.finish_list(drawn, &format!("{message} (cancelled)"))?;
        Ok(PromptError::Cancelled(PromptCancelledError::new()))
    }

    /// Run the interactive filter list: typing edits the query, arrows move
    /// the highlight, Tab (when configured) completes and Enter accepts.
    pub fn filter_list(&mut self, config: &FilterListConfig) -> PromptResult<String> {
        let mut edit = start_edit("");
        let mut index = 0usize;
        self.enable_raw();

        let render = |session: &mut PromptSession<'a>,
                      edit: &EditState,
                      index: usize|
         -> PromptResult<usize> {
            let found = (config.matches)(&edit.value);
            let hint = if found.is_empty() {
                config
                    .empty_hint
                    .as_ref()
                    .and_then(|hint| hint(&edit.value))
            } else {
                None
            };
            let start = window_start(index, found.len(), config.limit);
            let mut rows: Vec<String> = vec![format!("{} {}", config.message, render_edit(edit))];
            for (at, choice) in found.iter().enumerate().skip(start).take(config.limit) {
                rows.push(format!(
                    "{} {}",
                    if at == index { "❯" } else { " " },
                    choice
                ));
            }
            if let Some(hint) = hint {
                rows.push(hint);
            }
            if found.len() > config.limit {
                rows.push(format!("  … {} more", found.len() - config.limit));
            }
            session.render_rows(&rows)
        };

        let mut drawn = render(self, &edit, index)?;
        loop {
            let key = match self.next_key() {
                Ok(Some(key)) => key,
                Ok(None) => {
                    self.disable_raw();
                    return Err(self.cancel_list(drawn, &config.message)?);
                }
                Err(error) => {
                    self.disable_raw();
                    return Err(error);
                }
            };
            if is_cancel_key(&key) {
                self.disable_raw();
                return Err(self.cancel_list(drawn, &config.message)?);
            }
            if key == Key::Enter {
                let found = (config.matches)(&edit.value);
                let highlighted = found.get(index).map(String::as_str);
                if let Some(answer) = (config.accept)(&edit.value, highlighted) {
                    self.disable_raw();
                    self.finish_list(drawn, &format!("{} {}", config.message, answer))?;
                    return Ok(answer);
                }
                continue;
            }
            if key == Key::Tab {
                if let Some(complete) = &config.complete {
                    let found = (config.matches)(&edit.value);
                    let highlighted = found.get(index).map(String::as_str);
                    if let Some(query) = complete(highlighted, &found) {
                        edit = start_edit(&query);
                        index = 0;
                    }
                }
            } else {
                let next = apply_edit(&edit, &key);
                if next != edit {
                    edit = next;
                    index = 0;
                } else if key == Key::Up || key == Key::Down {
                    let count = (config.matches)(&edit.value).len();
                    if count > 0 {
                        let delta = if key == Key::Up { -1i64 } else { 1 };
                        index = ((index as i64 + delta).rem_euclid(count as i64)) as usize;
                    }
                } else {
                    continue;
                }
            }
            drawn = render(self, &edit, index)?;
        }
    }
}

// --------------------------------------------------------------- select

/// Options for `select`.
#[derive(Default)]
pub struct SelectOptions {
    /// Choice selected before the first key.
    pub initial: Option<String>,
    /// Choices shown but skipped by navigation.
    pub disabled: Vec<String>,
    /// Maximum choices drawn at once. Defaults to all of them.
    pub limit: Option<usize>,
    /// Wrap around at the ends. Defaults to true.
    pub loop_: Option<bool>,
}

impl SelectOptions {
    pub fn new() -> Self {
        SelectOptions::default()
    }
    pub fn initial(mut self, value: impl Into<String>) -> Self {
        self.initial = Some(value.into());
        self
    }
    pub fn disabled(mut self, disabled: Vec<String>) -> Self {
        self.disabled = disabled;
        self
    }
    pub fn limit(mut self, limit: usize) -> Self {
        self.limit = Some(limit);
        self
    }
    pub fn loop_(mut self, loop_: bool) -> Self {
        self.loop_ = Some(loop_);
        self
    }
}

impl<'a> PromptSession<'a> {
    /// Present choices and return the selected one.
    ///
    /// On a terminal the list is navigable with the arrow keys (or `j`/`k`)
    /// and Enter; over a pipe it falls back to numbered input.
    pub fn select(
        &mut self,
        message: &str,
        choices: &[&str],
        options: &SelectOptions,
    ) -> PromptResult<String> {
        if choices.is_empty() {
            return Err(PromptError::invalid("select requires at least one choice"));
        }
        let disabled: HashSet<&str> = options.disabled.iter().map(String::as_str).collect();
        let enabled = |at: usize| choices.get(at).is_some_and(|c| !disabled.contains(c));
        let limit = options.limit.unwrap_or(choices.len());
        let loop_ = options.loop_.unwrap_or(true);
        let mut index = edge_index(choices.len(), &enabled, false);

        if let Some(initial) = &options.initial {
            match choices.iter().position(|c| *c == initial.as_str()) {
                Some(at) => index = at,
                None => {
                    return Err(PromptError::invalid(format!(
                        "select initial \"{initial}\" is not a choice"
                    )));
                }
            }
            if disabled.contains(initial.as_str()) {
                return Err(PromptError::invalid(format!(
                    "select initial \"{initial}\" is disabled"
                )));
            }
        }
        if limit < 1 {
            return Err(PromptError::invalid(format!(
                "select limit must be a positive integer, received {limit}"
            )));
        }

        if !self.interactive {
            return self.select_numbered(message, choices, &disabled);
        }

        let mut drawn = self.draw_choices(
            message,
            &owned(choices),
            index,
            limit,
            &|choice, _at| {
                if disabled.contains(choice) {
                    format!("{choice} (disabled)")
                } else {
                    choice.to_string()
                }
            },
            &[],
        )?;
        self.enable_raw();
        loop {
            let key = match self.next_key() {
                Ok(Some(key)) => key,
                Ok(None) => {
                    self.disable_raw();
                    return Err(self.cancel_list(drawn, message)?);
                }
                Err(error) => {
                    self.disable_raw();
                    return Err(error);
                }
            };
            if is_cancel_key(&key) || key == Key::Char('q') {
                self.disable_raw();
                return Err(self.cancel_list(drawn, message)?);
            }
            if key == Key::Enter {
                let choice = choices.get(index).copied();
                match choice {
                    Some(choice) if !disabled.contains(choice) => {
                        self.disable_raw();
                        self.finish_list(drawn, &format!("{message} {choice}"))?;
                        return Ok(choice.to_string());
                    }
                    _ => continue,
                }
            }
            let Some(moved) = navigate_index(&key, index, choices.len(), limit, &enabled, loop_)
            else {
                continue;
            };
            index = moved;
            drawn = self.draw_choices(
                message,
                &owned(choices),
                index,
                limit,
                &|choice, _at| {
                    if disabled.contains(choice) {
                        format!("{choice} (disabled)")
                    } else {
                        choice.to_string()
                    }
                },
                &[],
            )?;
        }
    }

    fn select_numbered(
        &mut self,
        message: &str,
        choices: &[&str],
        disabled: &HashSet<&str>,
    ) -> PromptResult<String> {
        loop {
            let rows: Vec<String> = choices
                .iter()
                .enumerate()
                .map(|(i, choice)| {
                    if disabled.contains(choice) {
                        format!("  {}) {} (disabled)", i + 1, choice)
                    } else {
                        format!("  {}) {}", i + 1, choice)
                    }
                })
                .collect();
            self.write_out(&format!("{message}\n{}\n", rows.join("\n")))?;
            let answer = self.question("Choice: ")?.trim().to_string();
            let parsed: Option<usize> =
                if !answer.is_empty() && answer.chars().all(|c| c.is_ascii_digit()) {
                    answer.parse::<usize>().ok()
                } else {
                    None
                };
            match parsed {
                Some(n) if n >= 1 && n <= choices.len() => {
                    let choice = choices[n - 1];
                    if disabled.contains(choice) {
                        self.write_out(&format!("Choice {answer} is disabled.\n"))?;
                        continue;
                    }
                    return Ok(choice.to_string());
                }
                _ => {
                    self.write_out(&format!("Choose a number from 1 to {}.\n", choices.len()))?;
                }
            }
        }
    }
}

fn owned(choices: &[&str]) -> Vec<String> {
    choices.iter().map(|c| c.to_string()).collect()
}

// --------------------------------------------------------------- checkbox

/// Options for `checkbox`.
#[derive(Default)]
pub struct CheckboxOptions {
    /// 1-based indices checked when the answer is empty.
    pub defaults: Vec<usize>,
    /// Minimum number of selections.
    pub min: Option<usize>,
    /// Maximum number of selections.
    pub max: Option<usize>,
    /// Return an error message to reject the selection and ask again.
    pub validate: Option<Arc<dyn Fn(&[String]) -> Option<String> + Send + Sync>>,
    /// Choices shown but impossible to select.
    pub disabled: Vec<String>,
    /// Maximum choices drawn at once. Defaults to all of them.
    pub limit: Option<usize>,
}

impl CheckboxOptions {
    pub fn new() -> Self {
        CheckboxOptions::default()
    }
    pub fn defaults(mut self, defaults: Vec<usize>) -> Self {
        self.defaults = defaults;
        self
    }
    pub fn min(mut self, min: usize) -> Self {
        self.min = Some(min);
        self
    }
    pub fn max(mut self, max: usize) -> Self {
        self.max = Some(max);
        self
    }
    pub fn disabled(mut self, disabled: Vec<String>) -> Self {
        self.disabled = disabled;
        self
    }
    pub fn limit(mut self, limit: usize) -> Self {
        self.limit = Some(limit);
        self
    }
    pub fn validate<F>(mut self, validate: F) -> Self
    where
        F: Fn(&[String]) -> Option<String> + Send + Sync + 'static,
    {
        self.validate = Some(Arc::new(validate));
        self
    }
}

/// Parse `1 3` / `1,3` into sorted, de-duplicated 0-based indices.
fn parse_selection(answer: &str, count: usize) -> Option<Vec<usize>> {
    let mut picked: Vec<usize> = Vec::new();
    for token in answer.split(|c: char| c.is_whitespace() || c == ',') {
        if token.is_empty() {
            continue;
        }
        if !token.chars().all(|c| c.is_ascii_digit()) {
            return None;
        }
        let n: usize = token.parse().ok()?;
        if n < 1 || n > count {
            return None;
        }
        if !picked.contains(&(n - 1)) {
            picked.push(n - 1);
        }
    }
    picked.sort_unstable();
    Some(picked)
}

impl<'a> PromptSession<'a> {
    /// Present choices as checkboxes and return every selected choice.
    ///
    /// On a terminal: arrows (or `j`/`k`) move, Space toggles, `a` toggles
    /// all, Enter confirms. Over a pipe: numbers separated by spaces or
    /// commas (`1 3`); an empty answer uses `defaults`. The result follows
    /// the choice order.
    pub fn checkbox(
        &mut self,
        message: &str,
        choices: &[&str],
        options: &CheckboxOptions,
    ) -> PromptResult<Vec<String>> {
        if choices.is_empty() {
            return Err(PromptError::invalid(
                "checkbox requires at least one choice",
            ));
        }
        for index in &options.defaults {
            if *index < 1 || *index > choices.len() {
                return Err(PromptError::invalid(format!(
                    "checkbox default {index} is outside 1..{}",
                    choices.len()
                )));
            }
        }
        let disabled: HashSet<&str> = options.disabled.iter().map(String::as_str).collect();
        for index in &options.defaults {
            if disabled.contains(choices[index - 1]) {
                return Err(PromptError::invalid(format!(
                    "checkbox default {index} is disabled"
                )));
            }
        }
        let limit = options.limit.unwrap_or(choices.len());
        if limit < 1 {
            return Err(PromptError::invalid(format!(
                "checkbox limit must be a positive integer, received {limit}"
            )));
        }

        if !self.interactive {
            return self.checkbox_numbered(message, choices, options, &disabled);
        }

        let enabled = |at: usize| choices.get(at).is_some_and(|c| !disabled.contains(c));
        let mut selected: HashSet<usize> = options.defaults.iter().map(|index| index - 1).collect();
        let mut index = edge_index(choices.len(), &enabled, false);
        let mut problem: Option<String> = None;

        let render = |session: &mut PromptSession<'a>,
                      index: usize,
                      selected: &HashSet<usize>,
                      problem: &Option<String>|
         -> PromptResult<usize> {
            let extra: Vec<String> = problem.iter().cloned().collect();
            session.draw_choices(
                message,
                &owned(choices),
                index,
                limit,
                &|choice, at| {
                    let mark = if selected.contains(&at) { "[x]" } else { "[ ]" };
                    if disabled.contains(choice) {
                        format!("{mark} {choice} (disabled)")
                    } else {
                        format!("{mark} {choice}")
                    }
                },
                &extra,
            )
        };

        let mut drawn = render(self, index, &selected, &problem)?;
        self.enable_raw();
        loop {
            let key = match self.next_key() {
                Ok(Some(key)) => key,
                Ok(None) => {
                    self.disable_raw();
                    return Err(self.cancel_list(drawn, message)?);
                }
                Err(error) => {
                    self.disable_raw();
                    return Err(error);
                }
            };
            if is_cancel_key(&key) || key == Key::Char('q') {
                self.disable_raw();
                return Err(self.cancel_list(drawn, message)?);
            }
            if key == Key::Space {
                if enabled(index) && !selected.remove(&index) {
                    selected.insert(index);
                }
                problem = None;
            } else if key == Key::Char('a') {
                if choices
                    .iter()
                    .enumerate()
                    .all(|(at, _)| !enabled(at) || selected.contains(&at))
                {
                    selected.retain(|at| !enabled(*at));
                } else {
                    for at in 0..choices.len() {
                        if enabled(at) {
                            selected.insert(at);
                        }
                    }
                }
                problem = None;
            } else if key == Key::Enter {
                let values: Vec<String> = choices
                    .iter()
                    .enumerate()
                    .filter(|(at, _)| selected.contains(at))
                    .map(|(_, c)| c.to_string())
                    .collect();
                if let Some(min) = options.min {
                    if values.len() < min {
                        problem = Some(format!("Choose at least {min}."));
                    }
                }
                if problem.is_none() {
                    if let Some(max) = options.max {
                        if values.len() > max {
                            problem = Some(format!("Choose at most {max}."));
                        }
                    }
                }
                if problem.is_none() {
                    let rejected = options
                        .validate
                        .as_ref()
                        .and_then(|validate| validate(&values));
                    match rejected {
                        None => {
                            self.disable_raw();
                            let summary = format!("{message} {}", values.join(", "));
                            self.finish_list(drawn, summary.trim_end())?;
                            return Ok(values);
                        }
                        Some(rejected) => problem = Some(rejected),
                    }
                }
            } else {
                let Some(moved) = navigate_index(&key, index, choices.len(), limit, &enabled, true)
                else {
                    continue;
                };
                index = moved;
            }
            drawn = render(self, index, &selected, &problem)?;
        }
    }

    fn checkbox_numbered(
        &mut self,
        message: &str,
        choices: &[&str],
        options: &CheckboxOptions,
        disabled: &HashSet<&str>,
    ) -> PromptResult<Vec<String>> {
        loop {
            let rows: Vec<String> = choices
                .iter()
                .enumerate()
                .map(|(i, choice)| {
                    let mark = if options.defaults.contains(&(i + 1)) {
                        "[x]"
                    } else {
                        "[ ]"
                    };
                    if disabled.contains(choice) {
                        format!("  {mark} {}) {} (disabled)", i + 1, choice)
                    } else {
                        format!("  {mark} {}) {}", i + 1, choice)
                    }
                })
                .collect();
            self.write_out(&format!("{message}\n{}\n", rows.join("\n")))?;

            let answer = self.question("Selection: ")?.trim().to_string();
            let indices = if answer.is_empty() {
                let mut defaults: Vec<usize> = options.defaults.iter().map(|i| i - 1).collect();
                defaults.sort_unstable();
                defaults.dedup();
                Some(defaults)
            } else {
                parse_selection(&answer, choices.len())
            };

            let Some(indices) = indices else {
                self.write_out(&format!(
                    "Choose numbers from 1 to {}, separated by spaces or commas.\n",
                    choices.len()
                ))?;
                continue;
            };
            if indices.iter().any(|&i| disabled.contains(choices[i])) {
                self.write_out("Choose only enabled numbers.\n")?;
                continue;
            }
            if let Some(min) = options.min {
                if indices.len() < min {
                    self.write_out(&format!("Choose at least {min}.\n"))?;
                    continue;
                }
            }
            if let Some(max) = options.max {
                if indices.len() > max {
                    self.write_out(&format!("Choose at most {max}.\n"))?;
                    continue;
                }
            }
            let values: Vec<String> = indices.iter().map(|&i| choices[i].to_string()).collect();
            let problem = options
                .validate
                .as_ref()
                .and_then(|validate| validate(&values));
            match problem {
                None => return Ok(values),
                Some(problem) => self.write_out(&format!("{problem}\n"))?,
            }
        }
    }
}

// --------------------------------------------------------------- search / autocomplete

/// Options for `search`.
#[derive(Default)]
pub struct SearchOptions {
    /// Compare case-sensitively. Defaults to false.
    pub case_sensitive: Option<bool>,
    /// Maximum matches drawn at once. Defaults to 8.
    pub limit: Option<usize>,
}

impl SearchOptions {
    pub fn new() -> Self {
        SearchOptions::default()
    }
    pub fn case_sensitive(mut self, value: bool) -> Self {
        self.case_sensitive = Some(value);
        self
    }
    pub fn limit(mut self, limit: usize) -> Self {
        self.limit = Some(limit);
        self
    }
}

/// How typed text matches a choice in `autocomplete`.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum MatchKind {
    #[default]
    Prefix,
    Substring,
}

/// Options for `autocomplete`.
#[derive(Default)]
pub struct AutocompleteOptions {
    /// Accept free text when nothing matches. Defaults to false.
    pub allow_custom: Option<bool>,
    /// Compare case-sensitively. Defaults to false.
    pub case_sensitive: Option<bool>,
    /// Maximum suggestions drawn at once. Defaults to 8.
    pub limit: Option<usize>,
    /// How typed text matches a choice. Defaults to prefix.
    pub match_kind: Option<MatchKind>,
}

impl AutocompleteOptions {
    pub fn new() -> Self {
        AutocompleteOptions::default()
    }
    pub fn allow_custom(mut self, value: bool) -> Self {
        self.allow_custom = Some(value);
        self
    }
    pub fn case_sensitive(mut self, value: bool) -> Self {
        self.case_sensitive = Some(value);
        self
    }
    pub fn limit(mut self, limit: usize) -> Self {
        self.limit = Some(limit);
        self
    }
    pub fn match_kind(mut self, kind: MatchKind) -> Self {
        self.match_kind = Some(kind);
        self
    }
}

fn normalize(value: &str, case_sensitive: bool) -> String {
    if case_sensitive {
        value.to_string()
    } else {
        value.to_lowercase()
    }
}

fn matches_one(choice: &str, query: &str, case_sensitive: bool, kind: MatchKind) -> bool {
    let target = normalize(choice, case_sensitive);
    let needle = normalize(query, case_sensitive);
    match kind {
        MatchKind::Substring => target.contains(&needle),
        MatchKind::Prefix => target.starts_with(&needle),
    }
}

impl<'a> PromptSession<'a> {
    /// Filter `choices` by substring and return the selected one.
    ///
    /// On a terminal, typing narrows the list, arrows move and Enter
    /// selects. Over a pipe, answer with a number or a substring that
    /// matches exactly one choice.
    pub fn search(
        &mut self,
        message: &str,
        choices: &[&str],
        options: &SearchOptions,
    ) -> PromptResult<String> {
        if choices.is_empty() {
            return Err(PromptError::invalid("search requires at least one choice"));
        }
        let case_sensitive = options.case_sensitive.unwrap_or(false);
        let matches_of = |query: &str| -> Vec<String> {
            let needle = normalize(query, case_sensitive);
            choices
                .iter()
                .filter(|c| normalize(c, case_sensitive).contains(&needle))
                .map(|c| c.to_string())
                .collect()
        };
        let owned_choices = owned(choices);

        if !self.interactive {
            loop {
                let rows: Vec<String> = choices
                    .iter()
                    .enumerate()
                    .map(|(i, choice)| format!("  {}) {}", i + 1, choice))
                    .collect();
                self.write_out(&format!("{message}\n{}\n", rows.join("\n")))?;
                let answer = self.question("Search: ")?.trim().to_string();
                if !answer.is_empty() && answer.chars().all(|c| c.is_ascii_digit()) {
                    if let Ok(n) = answer.parse::<usize>() {
                        if n >= 1 && n <= choices.len() {
                            return Ok(choices[n - 1].to_string());
                        }
                    }
                    self.write_out(&format!("Choose a number from 1 to {}.\n", choices.len()))?;
                    continue;
                }
                let found = matches_of(&answer);
                if found.len() == 1 {
                    return Ok(found[0].clone());
                }
                if found.is_empty() {
                    self.write_out(&format!("No match for \"{answer}\".\n"))?;
                } else {
                    self.write_out(&format!(
                        "Matches {}. Be more specific.\n",
                        found.join(", ")
                    ))?;
                }
            }
        }

        let limit = options.limit.unwrap_or(8);
        if limit < 1 {
            return Err(PromptError::invalid(format!(
                "search limit must be a positive integer, received {limit}"
            )));
        }
        self.filter_list(&FilterListConfig {
            message: message.to_string(),
            limit,
            matches: Arc::new(move |query: &str| {
                let needle = normalize(query, case_sensitive);
                owned_choices
                    .iter()
                    .filter(|c| normalize(c, case_sensitive).contains(&needle))
                    .cloned()
                    .collect()
            }),
            empty_hint: Some(Arc::new(|_query| Some("  no match".to_string()))),
            accept: Arc::new(|_query, choice| choice.map(ToString::to_string)),
            complete: None,
        })
    }

    /// Ask for text with suggestions from `choices`.
    ///
    /// On a terminal, typing filters the list; arrows move, Tab completes
    /// and Enter accepts. Over a pipe, the line is matched by prefix (or
    /// substring).
    pub fn autocomplete(
        &mut self,
        message: &str,
        choices: &[&str],
        options: &AutocompleteOptions,
    ) -> PromptResult<String> {
        let allow_custom = options.allow_custom.unwrap_or(false);
        let case_sensitive = options.case_sensitive.unwrap_or(false);
        let match_kind = options.match_kind.unwrap_or_default();
        let owned_choices = owned(choices);

        if !self.interactive {
            let joined = choices.join(", ");
            let validate = {
                let choices_owned: Vec<String> = owned(choices);
                let joined_for_validate = joined.clone();
                move |answer: &str| -> Option<String> {
                    if allow_custom
                        || choices_owned
                            .iter()
                            .any(|c| matches_one(c, answer, case_sensitive, match_kind))
                    {
                        None
                    } else {
                        Some(format!("Choose one of: {joined_for_validate}"))
                    }
                }
            };
            let text_options = TextOptions::default().validate(validate);
            let value = self.text(&format!("{message} ({joined})"), &text_options)?;
            // An exact answer wins over a longer choice that merely matches it.
            if let Some(exact) = choices
                .iter()
                .find(|c| normalize(c, case_sensitive) == normalize(&value, case_sensitive))
            {
                return Ok(exact.to_string());
            }
            if let Some(first) = choices
                .iter()
                .find(|c| matches_one(c, &value, case_sensitive, match_kind))
            {
                return Ok(first.to_string());
            }
            return Ok(value);
        }

        let limit = options.limit.unwrap_or(8);
        if limit < 1 {
            return Err(PromptError::invalid(format!(
                "autocomplete limit must be a positive integer, received {limit}"
            )));
        }
        self.filter_list(&FilterListConfig {
            message: message.to_string(),
            limit,
            matches: Arc::new(move |query: &str| {
                owned_choices
                    .iter()
                    .filter(|c| matches_one(c, query, case_sensitive, match_kind))
                    .cloned()
                    .collect()
            }),
            empty_hint: Some(Arc::new(|query| {
                if query.is_empty() {
                    None
                } else {
                    Some("  no match".to_string())
                }
            })),
            accept: Arc::new(move |query, choice| {
                choice.map(ToString::to_string).or_else(|| {
                    if allow_custom {
                        Some(query.to_string())
                    } else {
                        None
                    }
                })
            }),
            complete: Some(Arc::new(|choice, found| {
                choice
                    .map(ToString::to_string)
                    .or_else(|| found.first().cloned())
            })),
        })
    }
}

// --------------------------------------------------------------- editor

/// Options for `editor`.
#[derive(Default)]
pub struct EditorOptions {
    /// Editor command, split like a shell line. Defaults to `$VISUAL`, then `$EDITOR`.
    pub command: Option<String>,
    /// Initial buffer.
    pub default: Option<String>,
    /// Temporary file suffix. Defaults to `.txt`.
    pub extension: Option<String>,
    /// Terminator for the multiline fallback. Defaults to `.`.
    pub end: Option<String>,
    /// Return an error message to reject the value and open the editor again.
    pub validate: Option<Arc<dyn Fn(&str) -> Option<String> + Send + Sync>>,
}

impl EditorOptions {
    pub fn new() -> Self {
        EditorOptions::default()
    }
    pub fn command(mut self, command: impl Into<String>) -> Self {
        self.command = Some(command.into());
        self
    }
    pub fn default_value(mut self, value: impl Into<String>) -> Self {
        self.default = Some(value.into());
        self
    }
    pub fn extension(mut self, extension: impl Into<String>) -> Self {
        self.extension = Some(extension.into());
        self
    }
    pub fn end(mut self, end: impl Into<String>) -> Self {
        self.end = Some(end.into());
        self
    }
    pub fn validate<F>(mut self, validate: F) -> Self
    where
        F: Fn(&str) -> Option<String> + Send + Sync + 'static,
    {
        self.validate = Some(Arc::new(validate));
        self
    }
}

/// Split a command line into arguments, honouring single and double quotes.
fn split_command(command: &str) -> Vec<String> {
    let mut parts: Vec<String> = Vec::new();
    let mut current = String::new();
    let mut quote: Option<char> = None;
    let mut started = false;

    for ch in command.chars() {
        match quote {
            Some(q) => {
                if ch == q {
                    quote = None;
                } else {
                    current.push(ch);
                }
            }
            None if ch == '"' || ch == '\'' => {
                quote = Some(ch);
                started = true;
            }
            None if ch.is_whitespace() => {
                if started {
                    parts.push(std::mem::take(&mut current));
                    started = false;
                }
            }
            None => {
                current.push(ch);
                started = true;
            }
        }
    }
    if started {
        parts.push(current);
    }
    parts
}

/// Editors end the file with a newline; the prompt value should not keep it.
fn strip_trailing_newline(value: &str) -> String {
    let mut out = value.to_string();
    if out.ends_with('\n') {
        out.pop();
        if out.ends_with('\r') {
            out.pop();
        }
    }
    out
}

impl<'a> PromptSession<'a> {
    /// Read text through `$VISUAL` / `$EDITOR` (or `options.command`).
    ///
    /// Without an editor the prompt falls back to `multiline`. Invalid
    /// values returned by `validate` reopen the editor with the rejected
    /// content.
    pub fn editor(&mut self, message: &str, options: &EditorOptions) -> PromptResult<String> {
        let command = [
            options.command.clone(),
            std::env::var("VISUAL").ok(),
            std::env::var("EDITOR").ok(),
        ]
        .into_iter()
        .flatten()
        .find(|value| !value.trim().is_empty());

        let Some(command) = command else {
            let fallback = MultilineOptions {
                end: options.end.clone(),
                default: options.default.clone(),
            };
            return self.multiline(message, &fallback);
        };

        let extension = options.extension.as_deref().unwrap_or(".txt");
        let unique = format!(
            "buicl-editor-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        );
        let directory = std::env::temp_dir().join(unique);
        std::fs::create_dir_all(&directory)?;
        let file = directory.join(format!("buffer{extension}"));
        let mut content = options.default.clone().unwrap_or_default();

        let run = (|| -> PromptResult<String> {
            loop {
                std::fs::write(&file, &content)?;
                let parts = split_command(&command);
                let Some((program, args)) = parts.split_first() else {
                    return Err(PromptError::Other("editor command is empty".to_string()));
                };
                let status = std::process::Command::new(program)
                    .args(args)
                    .arg(&file)
                    .status()
                    .map_err(|e| PromptError::Other(e.to_string()))?;
                if !status.success() {
                    let detail = match status.code() {
                        Some(code) => format!("code {code}"),
                        None => "signal".to_string(),
                    };
                    return Err(PromptError::Other(format!("editor exited with {detail}")));
                }
                let read_back = std::fs::read_to_string(&file)?;
                content = strip_trailing_newline(&read_back);
                let problem = options
                    .validate
                    .as_ref()
                    .and_then(|validate| validate(&content));
                match problem {
                    None => return Ok(content.clone()),
                    Some(problem) => self.write_out(&format!("{problem}\n"))?,
                }
            }
        })();

        let _ = std::fs::remove_dir_all(&directory);
        run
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
