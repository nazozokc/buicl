//! Small terminal renderers built on the core width helpers.
//!
//! Everything here is pure except `Logger` and `Spinner`, which write
//! through a caller-supplied `IO`. No renderer touches the process.
//! Port of `packages/render`.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use crate::io::Io;
use crate::style::{create_painter, Painter};
use crate::width::{display_width, pad_end, wrap_text};

/// Pad on the left to a cell width, for right-aligned columns.
fn pad_start(text: &str, width: usize) -> String {
    format!(
        "{}{text}",
        " ".repeat(width.saturating_sub(display_width(text)))
    )
}

/// Alignment of one table column.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Align {
    Left,
    Right,
    Center,
}

/// Wrap limit for table cells: one limit for all columns, or one per column.
#[derive(Debug, Clone)]
pub enum MaxWidth {
    One(usize),
    Per(Vec<usize>),
}

/// A plain text table; widths are measured in terminal cells, not code units.
#[derive(Debug, Clone, Default)]
pub struct TableOptions {
    /// Optional header row, rendered bold.
    pub head: Option<Vec<String>>,
    pub rows: Vec<Vec<String>>,
    /// Per-column alignment; defaults to left.
    pub align: Vec<Align>,
    /// Spaces between columns. Defaults to 2.
    pub gap: Option<usize>,
    /// Wrap cells to this many cells per column.
    ///
    /// Cells that already contain ANSI escapes are left on one line rather
    /// than mis-measured.
    pub max_width: Option<MaxWidth>,
    pub painter: Option<Painter>,
}

impl TableOptions {
    pub fn new(rows: Vec<Vec<String>>) -> Self {
        TableOptions {
            rows,
            ..Default::default()
        }
    }

    pub fn head(mut self, head: Vec<String>) -> Self {
        self.head = Some(head);
        self
    }

    pub fn align(mut self, align: Vec<Align>) -> Self {
        self.align = align;
        self
    }

    pub fn gap(mut self, gap: usize) -> Self {
        self.gap = Some(gap);
        self
    }

    pub fn max_width(mut self, max_width: MaxWidth) -> Self {
        self.max_width = Some(max_width);
        self
    }

    pub fn painter(mut self, painter: Painter) -> Self {
        self.painter = Some(painter);
        self
    }
}

/// One column's wrap limit, when it is a positive number.
fn max_width_of(max_width: &Option<MaxWidth>, column: usize) -> Option<usize> {
    let value = match max_width {
        None => None,
        Some(MaxWidth::One(n)) => Some(*n),
        Some(MaxWidth::Per(list)) => list.get(column).copied(),
    }?;
    if value < 1 {
        None
    } else {
        Some(value)
    }
}

/// Center `text` in `width` cells.
fn pad_center(text: &str, width: usize) -> String {
    let pad = width.saturating_sub(display_width(text));
    let left = pad / 2;
    format!("{}{text}{}", " ".repeat(left), " ".repeat(pad - left))
}

/// Align one line in its column.
fn align_cell(text: &str, width: usize, align: Align) -> String {
    match align {
        Align::Right => pad_start(text, width),
        Align::Center => pad_center(text, width),
        Align::Left => pad_end(text, width),
    }
}

/// Physical lines of a cell, wrapped when a limit is set.
fn cell_lines(text: &str, max: Option<usize>) -> Vec<String> {
    let lines: Vec<String> = text.split('\n').map(ToString::to_string).collect();
    match max {
        None => lines,
        Some(max) => lines
            .iter()
            .flat_map(|line| {
                if line.contains('\u{1b}') {
                    vec![line.clone()]
                } else {
                    wrap_text(line, max)
                }
            })
            .collect(),
    }
}

/// Render rows as aligned columns.
pub fn table(options: &TableOptions) -> String {
    let gap = options.gap.unwrap_or(2);
    let painter = options.painter.unwrap_or_else(|| create_painter(false));
    let mut all: Vec<&Vec<String>> = Vec::new();
    if let Some(head) = &options.head {
        all.push(head);
    }
    all.extend(options.rows.iter());
    if all.is_empty() {
        return String::new();
    }

    let column_count = all.iter().map(|row| row.len()).max().unwrap_or(0);
    let widths: Vec<usize> = (0..column_count)
        .map(|column| {
            let max = max_width_of(&options.max_width, column);
            all.iter()
                .map(|row| {
                    let cell = row.get(column).map(String::as_str).unwrap_or("");
                    cell_lines(cell, max)
                        .iter()
                        .map(|line| display_width(line))
                        .max()
                        .unwrap_or(0)
                })
                .max()
                .unwrap_or(0)
        })
        .collect();

    let render_row = |row: &[String], bold_row: bool| -> String {
        let lines: Vec<Vec<String>> = widths
            .iter()
            .enumerate()
            .map(|(column, _)| {
                let cell = row.get(column).map(String::as_str).unwrap_or("");
                cell_lines(cell, max_width_of(&options.max_width, column))
            })
            .collect();
        let height = lines
            .iter()
            .map(|cell| cell.len())
            .max()
            .unwrap_or(0)
            .max(1);
        let mut rendered: Vec<String> = Vec::new();

        for line in 0..height {
            let mut cells: Vec<String> = Vec::new();
            for (column, width) in widths.iter().enumerate() {
                let text = lines
                    .get(column)
                    .and_then(|cell| cell.get(line))
                    .map(String::as_str)
                    .unwrap_or("");
                let align = options.align.get(column).copied().unwrap_or(Align::Left);
                let padded = align_cell(text, *width, align);
                // The last cell needs no padding. Trim before styling: after
                // the ANSI reset, trimming would no longer see the spaces.
                let cell = if column + 1 == widths.len() {
                    padded.trim_end().to_string()
                } else {
                    padded
                };
                cells.push(if bold_row { painter.bold(&cell) } else { cell });
            }
            rendered.push(cells.join(&" ".repeat(gap)).trim_end().to_string());
        }

        rendered.join("\n")
    };

    let mut parts: Vec<String> = Vec::new();
    if let Some(head) = &options.head {
        parts.push(render_row(head, true));
    }
    for row in &options.rows {
        parts.push(render_row(row, false));
    }
    parts.join("\n")
}

/// Fill direction for `columns`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Direction {
    /// Fill rows left-to-right (default).
    #[default]
    Row,
    /// Fill columns top-to-bottom, like `ls`.
    Column,
}

/// Multi-column layout for short items such as command lists.
#[derive(Debug, Clone, Default)]
pub struct ColumnsOptions {
    /// Total width in cells. Defaults to 80.
    pub width: Option<usize>,
    /// Spaces between columns. Defaults to 2.
    pub gap: Option<usize>,
    /// Fill rows left-to-right (default) or columns top-to-bottom, like `ls`.
    pub direction: Direction,
}

impl ColumnsOptions {
    pub fn new() -> Self {
        ColumnsOptions::default()
    }

    pub fn width(mut self, width: usize) -> Self {
        self.width = Some(width);
        self
    }

    pub fn gap(mut self, gap: usize) -> Self {
        self.gap = Some(gap);
        self
    }

    pub fn direction(mut self, direction: Direction) -> Self {
        self.direction = direction;
        self
    }
}

/// Lay items out in as many columns as fit.
pub fn columns(items: &[&str], options: &ColumnsOptions) -> String {
    if items.is_empty() {
        return String::new();
    }

    let width = options.width.unwrap_or(80);
    let gap = options.gap.unwrap_or(2);
    let cell = items
        .iter()
        .map(|item| display_width(item))
        .max()
        .unwrap_or(0);
    let count = ((width + gap) / (cell + gap).max(1)).max(1);

    // Column-major order keeps a list readable top-to-bottom inside each
    // column; slots are placed by index and holes are dropped.
    let mut ordered: Vec<Option<String>> = Vec::new();
    if options.direction == Direction::Column {
        let rows = items.len().div_ceil(count);
        for (at, item) in items.iter().enumerate() {
            let column = at / rows;
            let row = at % rows;
            let slot = row * count + column;
            if ordered.len() <= slot {
                ordered.resize_with(slot + 1, || None);
            }
            ordered[slot] = Some(item.to_string());
        }
    } else {
        ordered = items.iter().map(|item| Some(item.to_string())).collect();
    }

    let mut lines: Vec<String> = Vec::new();
    let mut index = 0;
    while index < ordered.len() {
        let row: Vec<String> = ordered[index..(index + count).min(ordered.len())]
            .iter()
            .filter_map(|slot| slot.clone())
            .collect();
        if !row.is_empty() {
            let joined = row
                .iter()
                .map(|item| pad_end(item, cell))
                .collect::<Vec<_>>()
                .join(&" ".repeat(gap));
            lines.push(joined.trim_end().to_string());
        }
        index += count;
    }

    lines.join("\n")
}

/// Severity of a log line. `Silent` disables output.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum LogLevel {
    Debug = 10,
    Info = 20,
    Warn = 30,
    Error = 40,
    Silent = 100,
}

impl LogLevel {
    pub fn as_str(&self) -> &'static str {
        match self {
            LogLevel::Debug => "debug",
            LogLevel::Info => "info",
            LogLevel::Warn => "warn",
            LogLevel::Error => "error",
            LogLevel::Silent => "silent",
        }
    }
}

fn level_value(level: LogLevel) -> i32 {
    level as i32
}

/// Options for `logger`.
#[derive(Debug, Clone, Default)]
pub struct LoggerOptions {
    /// Minimum level to print. Defaults to `info`.
    pub level: Option<LogLevel>,
    pub painter: Option<Painter>,
    /// Prefix every line with this scope, e.g. a module name.
    pub scope: Option<String>,
    /// Prefix every line with an ISO timestamp.
    pub timestamps: bool,
}

impl LoggerOptions {
    pub fn new() -> Self {
        LoggerOptions::default()
    }

    pub fn level(mut self, level: LogLevel) -> Self {
        self.level = Some(level);
        self
    }

    pub fn painter(mut self, painter: Painter) -> Self {
        self.painter = Some(painter);
        self
    }

    pub fn scope(mut self, scope: impl Into<String>) -> Self {
        self.scope = Some(scope.into());
        self
    }

    pub fn timestamps(mut self, timestamps: bool) -> Self {
        self.timestamps = timestamps;
        self
    }
}

/// ISO-8601 UTC timestamp (`Date.toISOString()` shape), computed from the
/// system clock without a date library: days-to-civil conversion.
fn iso_timestamp() -> String {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    let millis = now.subsec_millis();
    let secs = now.as_secs() as i64;
    let days = secs.div_euclid(86_400);
    let day_secs = secs.rem_euclid(86_400);
    let (hour, minute, second) = (day_secs / 3600, (day_secs % 3600) / 60, day_secs % 60);
    // Howard Hinnant's civil-from-days algorithm.
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if month <= 2 { y + 1 } else { y };
    format!("{year:04}-{month:02}-{day:02}T{hour:02}:{minute:02}:{second:02}.{millis:03}Z")
}

/// A levelled writer bound to one `IO`.
pub struct Logger<'a> {
    io: &'a dyn Io,
    level: LogLevel,
    painter: Painter,
    scope: Option<String>,
    timestamps: bool,
}

impl<'a> Logger<'a> {
    fn enabled(&self, candidate: LogLevel) -> bool {
        self.level != LogLevel::Silent && level_value(candidate) >= level_value(self.level)
    }

    fn prefix(&self) -> String {
        let mut parts: Vec<String> = Vec::new();
        if self.timestamps {
            parts.push(iso_timestamp());
        }
        if let Some(scope) = &self.scope {
            if !scope.is_empty() {
                parts.push(format!("[{scope}]"));
            }
        }
        if parts.is_empty() {
            String::new()
        } else {
            format!("{} ", parts.join(" "))
        }
    }

    pub fn level(&self) -> LogLevel {
        self.level
    }

    pub fn debug(&self, message: &str) {
        if self.enabled(LogLevel::Debug) {
            self.io.stdout(&format!(
                "{}{} {}\n",
                self.prefix(),
                self.painter.dim("debug:"),
                message
            ));
        }
    }

    pub fn info(&self, message: &str) {
        if self.enabled(LogLevel::Info) {
            self.io.stdout(&format!("{}{}\n", self.prefix(), message));
        }
    }

    pub fn warn(&self, message: &str) {
        if self.enabled(LogLevel::Warn) {
            self.io.stderr(&format!(
                "{}{} {}\n",
                self.prefix(),
                self.painter.yellow("warning:"),
                message
            ));
        }
    }

    pub fn error(&self, message: &str) {
        if self.enabled(LogLevel::Error) {
            self.io.stderr(&format!(
                "{}{} {}\n",
                self.prefix(),
                self.painter.red("error:"),
                message
            ));
        }
    }

    /// A logger that appends `scope` to this one's scope.
    pub fn child(&self, scope: &str) -> Logger<'a> {
        let joined = match &self.scope {
            None => scope.to_string(),
            Some(existing) if existing.is_empty() => scope.to_string(),
            Some(existing) => format!("{existing}.{scope}"),
        };
        Logger {
            io: self.io,
            level: self.level,
            painter: self.painter,
            scope: Some(joined),
            timestamps: self.timestamps,
        }
    }
}

/// Build a levelled logger. `debug` and `info` go to stdout; `warn` and
/// `error` go to stderr.
pub fn logger(io: &dyn Io, options: LoggerOptions) -> Logger<'_> {
    Logger {
        io,
        level: options.level.unwrap_or(LogLevel::Info),
        painter: options.painter.unwrap_or_else(|| create_painter(false)),
        scope: options.scope,
        timestamps: options.timestamps,
    }
}

/// Options for `spinner`.
#[derive(Debug, Clone, Default)]
pub struct SpinnerOptions {
    /// Animation frames. Defaults to a braille cycle.
    pub frames: Option<Vec<String>>,
    /// Milliseconds per frame. Defaults to 80.
    pub interval: Option<u64>,
    /// Append the elapsed time to the final line. Defaults to false.
    pub elapsed: bool,
    pub painter: Option<Painter>,
}

impl SpinnerOptions {
    pub fn new() -> Self {
        SpinnerOptions::default()
    }

    pub fn frames(mut self, frames: Vec<String>) -> Self {
        self.frames = Some(frames);
        self
    }

    pub fn interval(mut self, interval: u64) -> Self {
        self.interval = Some(interval);
        self
    }

    pub fn elapsed(mut self, elapsed: bool) -> Self {
        self.elapsed = elapsed;
        self
    }

    pub fn painter(mut self, painter: Painter) -> Self {
        self.painter = Some(painter);
        self
    }
}

const DEFAULT_FRAMES: [&str; 10] = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

struct SpinnerState {
    text: String,
    frame: usize,
    started_at: Option<Instant>,
    running: bool,
}

/// A minimal terminal spinner.
///
/// On a non-TTY the animation is skipped: `start`/`update` print nothing and
/// `stop` prints the final text, so logs and pipes stay clean. The IO is
/// held as `Arc<dyn Io>` so the animation thread can own it.
pub struct Spinner {
    io: Arc<dyn Io>,
    frames: Vec<String>,
    interval_ms: u64,
    elapsed: bool,
    painter: Painter,
    state: Arc<Mutex<SpinnerState>>,
    thread: Mutex<Option<std::thread::JoinHandle<()>>>,
    stop_flag: Arc<AtomicBool>,
}

impl Spinner {
    fn clear(io: &dyn Io) {
        if io.is_tty() {
            io.stdout("\r\u{1b}[K");
        }
    }

    fn draw(io: &dyn Io, painter: &Painter, frames: &[String], state: &mut SpinnerState) {
        Self::clear(io);
        let frame = frames
            .get(state.frame % frames.len().max(1))
            .map(String::as_str)
            .unwrap_or("");
        io.stdout(&format!("{} {}", painter.cyan(frame), state.text));
        state.frame += 1;
    }

    fn elapsed_suffix(&self, state: &SpinnerState) -> String {
        if !self.elapsed {
            return String::new();
        }
        match state.started_at {
            Some(started) => format!(" ({:.1}s)", started.elapsed().as_secs_f64()),
            None => String::new(),
        }
    }

    fn halt(&self) {
        let was_running = {
            let mut state = self.state.lock().expect("spinner state poisoned");
            let was = state.running;
            state.running = false;
            was
        };
        if !was_running {
            return;
        }
        self.stop_flag.store(true, Ordering::SeqCst);
        if let Some(handle) = self.thread.lock().expect("spinner thread poisoned").take() {
            let _ = handle.join();
        }
        Self::clear(self.io.as_ref());
    }

    fn finish(&self, painted: String, next: Option<&str>) {
        self.halt();
        let mut state = self.state.lock().expect("spinner state poisoned");
        let label = next
            .map(ToString::to_string)
            .unwrap_or_else(|| state.text.clone());
        let suffix = self.elapsed_suffix(&state);
        state.text = String::new();
        state.started_at = None;
        drop(state);
        if label.is_empty() {
            self.io.stdout(&format!("{painted}{suffix}\n"));
        } else {
            self.io.stdout(&format!("{painted} {label}{suffix}\n"));
        }
    }

    pub fn start(&self, text: &str) {
        {
            let mut state = self.state.lock().expect("spinner state poisoned");
            state.text = text.to_string();
            state.started_at = Some(Instant::now());
        }
        if !self.io.is_tty() {
            return;
        }
        if self.state.lock().expect("spinner state poisoned").running {
            return;
        }
        {
            let mut state = self.state.lock().expect("spinner state poisoned");
            Self::draw(self.io.as_ref(), &self.painter, &self.frames, &mut state);
            state.running = true;
        }
        self.stop_flag.store(false, Ordering::SeqCst);
        let io = self.io.clone();
        let painter = self.painter;
        let frames = self.frames.clone();
        let state = self.state.clone();
        let stop_flag = self.stop_flag.clone();
        let interval = self.interval_ms;
        let handle = std::thread::spawn(move || {
            let mut slept = 0u64;
            while !stop_flag.load(Ordering::SeqCst) {
                if slept >= interval {
                    let mut guard = state.lock().expect("spinner state poisoned");
                    if !guard.running {
                        break;
                    }
                    Self::draw(io.as_ref(), &painter, &frames, &mut guard);
                    slept = 0;
                }
                std::thread::sleep(Duration::from_millis(5));
                slept += 5;
            }
        });
        *self.thread.lock().expect("spinner thread poisoned") = Some(handle);
    }

    pub fn update(&self, text: &str) {
        let mut state = self.state.lock().expect("spinner state poisoned");
        state.text = text.to_string();
        if state.running {
            Self::draw(self.io.as_ref(), &self.painter, &self.frames, &mut state);
        }
    }

    /// Stop and, when `text` is given, leave it on the line.
    pub fn stop(&self, text: Option<&str>) {
        self.halt();
        let mut state = self.state.lock().expect("spinner state poisoned");
        let label = text
            .map(ToString::to_string)
            .unwrap_or_else(|| state.text.clone());
        let show = text.is_some() || !state.text.is_empty();
        state.text = String::new();
        state.started_at = None;
        drop(state);
        if show {
            self.io.stdout(&format!("{label}\n"));
        }
    }

    /// Stop with a success mark.
    pub fn succeed(&self, text: Option<&str>) {
        let painted = self.painter.green("✔");
        self.finish(painted, text);
    }

    /// Stop with a failure mark.
    pub fn fail(&self, text: Option<&str>) {
        let painted = self.painter.red("✖");
        self.finish(painted, text);
    }

    /// Stop with a warning mark.
    pub fn warn(&self, text: Option<&str>) {
        let painted = self.painter.yellow("⚠");
        self.finish(painted, text);
    }
}

/// Animate a short status line while work runs.
pub fn spinner(io: Arc<dyn Io>, options: SpinnerOptions) -> Spinner {
    Spinner {
        io,
        frames: options
            .frames
            .unwrap_or_else(|| DEFAULT_FRAMES.iter().map(|f| f.to_string()).collect()),
        interval_ms: options.interval.unwrap_or(80),
        elapsed: options.elapsed,
        painter: options.painter.unwrap_or_else(|| create_painter(false)),
        state: Arc::new(Mutex::new(SpinnerState {
            text: String::new(),
            frame: 0,
            started_at: None,
            running: false,
        })),
        thread: Mutex::new(None),
        stop_flag: Arc::new(AtomicBool::new(false)),
    }
}
