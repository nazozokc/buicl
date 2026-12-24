//! Construction of the real `IO`, the only place that touches the process
//! (besides `main`).

use std::collections::HashMap;
use std::io::IsTerminal;
use std::io::Write;
use std::sync::Mutex;

use crate::style::detect_color;

/// Everything the toolkit itself needs to talk to the outside world.
///
/// Methods take `&self` (the real implementation locks stdout per write) so a
/// `RunContext` can be shared with hooks without ` interior mutability`
/// gymnastics at call sites; capturing implementations use a mutex.
pub trait Io: Send + Sync {
    /// Write to standard output, newline included by the caller.
    fn stdout(&self, text: &str);
    /// Write to standard error, newline included by the caller.
    fn stderr(&self, text: &str);
    /// Environment snapshot taken when the IO was built.
    fn env(&self) -> &HashMap<String, String>;
    fn is_tty(&self) -> bool;
    fn color(&self) -> bool;
    /// Terminal width in cells, when the output stream knows it.
    fn columns(&self) -> Option<u16>;
}

/// The process-backed IO: real stdout/stderr, real environment.
pub struct RealIo {
    env: HashMap<String, String>,
    is_tty: bool,
    color: bool,
    columns: Option<u16>,
}

/// Overrides for [`create_io`]; unset fields fall back to the process.
#[derive(Default)]
pub struct IoOverrides {
    pub env: Option<HashMap<String, String>>,
    pub is_tty: Option<bool>,
    pub color: Option<bool>,
    pub columns: Option<Option<u16>>,
}

impl RealIo {
    fn from_parts(
        env: HashMap<String, String>,
        is_tty: bool,
        color: Option<bool>,
        columns: Option<u16>,
    ) -> Self {
        let color = color.unwrap_or_else(|| detect_color(&env, is_tty));
        RealIo {
            env,
            is_tty,
            color,
            columns,
        }
    }

    /// A fully custom IO (used by tests through the overrides builder).
    pub fn new(
        env: HashMap<String, String>,
        is_tty: bool,
        color: bool,
        columns: Option<u16>,
    ) -> Self {
        RealIo {
            env,
            is_tty,
            color,
            columns,
        }
    }
}

impl Io for RealIo {
    fn stdout(&self, text: &str) {
        let mut lock = std::io::stdout().lock();
        let _ = lock.write_all(text.as_bytes());
        let _ = lock.flush();
    }

    fn stderr(&self, text: &str) {
        let mut lock = std::io::stderr().lock();
        let _ = lock.write_all(text.as_bytes());
        let _ = lock.flush();
    }

    fn env(&self) -> &HashMap<String, String> {
        &self.env
    }

    fn is_tty(&self) -> bool {
        self.is_tty
    }

    fn color(&self) -> bool {
        self.color
    }

    fn columns(&self) -> Option<u16> {
        self.columns
    }
}

/// Terminal width from the `COLUMNS` environment variable, if it parses.
fn columns_from_env(env: &HashMap<String, String>) -> Option<u16> {
    env.get("COLUMNS")
        .and_then(|value| value.trim().parse::<u32>().ok())
        .and_then(|n| u16::try_from(n).ok())
        .filter(|n| *n > 0)
}

#[cfg(unix)]
pub(crate) fn terminal_columns() -> Option<u16> {
    #[repr(C)]
    struct Winsize {
        ws_row: u16,
        ws_col: u16,
        ws_xpixel: u16,
        ws_ypixel: u16,
    }
    extern "C" {
        fn ioctl(fd: i32, request: usize, ...) -> i32;
    }
    #[cfg(target_os = "linux")]
    const TIOCGWINSZ: usize = 0x5413;
    #[cfg(not(target_os = "linux"))]
    const TIOCGWINSZ: usize = 0x4008_7468;
    let mut ws = Winsize {
        ws_row: 0,
        ws_col: 0,
        ws_xpixel: 0,
        ws_ypixel: 0,
    };
    let rc = unsafe { ioctl(1, TIOCGWINSZ, &mut ws as *mut Winsize) };
    if rc == 0 && ws.ws_col > 0 {
        Some(ws.ws_col)
    } else {
        None
    }
}

#[cfg(not(unix))]
pub(crate) fn terminal_columns() -> Option<u16> {
    None
}

/// Build an `IO`, defaulting to the real process streams and replacing only
/// the fields given.
pub fn create_io(overrides: IoOverrides) -> RealIo {
    let env = overrides.env.unwrap_or_else(|| std::env::vars().collect());
    let is_tty = overrides
        .is_tty
        .unwrap_or_else(|| std::io::stdout().is_terminal());
    let columns = match overrides.columns {
        Some(columns) => columns,
        None => terminal_columns().or_else(|| columns_from_env(&env)),
    };
    RealIo::from_parts(env, is_tty, overrides.color, columns)
}

/// A capturing IO: records instead of writing. Used by tests through
/// [`crate::testing::CaptureIo`] (which is this type with a nicer name at the
/// capture site); kept here so `Io` implementations share one buffer type.
pub struct BufferIo {
    pub(crate) out: Mutex<String>,
    pub(crate) err: Mutex<String>,
    env: HashMap<String, String>,
    is_tty: bool,
    color: bool,
    columns: Option<u16>,
}

impl BufferIo {
    pub fn new(
        env: HashMap<String, String>,
        is_tty: bool,
        color: bool,
        columns: Option<u16>,
    ) -> Self {
        BufferIo {
            out: Mutex::new(String::new()),
            err: Mutex::new(String::new()),
            env,
            is_tty,
            color,
            columns,
        }
    }
}

impl Io for BufferIo {
    fn stdout(&self, text: &str) {
        self.out
            .lock()
            .expect("capture mutex poisoned")
            .push_str(text);
    }

    fn stderr(&self, text: &str) {
        self.err
            .lock()
            .expect("capture mutex poisoned")
            .push_str(text);
    }

    fn env(&self) -> &HashMap<String, String> {
        &self.env
    }

    fn is_tty(&self) -> bool {
        self.is_tty
    }

    fn color(&self) -> bool {
        self.color
    }

    fn columns(&self) -> Option<u16> {
        self.columns
    }
}
