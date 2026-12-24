//! A capturing `IO` for tests.
//!
//! `run` never touches the process when it is given an `IO`, so a test needs
//! no mocking framework: hand it this and read back what was written.

use std::collections::HashMap;

use crate::cli::Cli;
use crate::io::{BufferIo, Io};

/// A capturing `IO`: records instead of writing, and doubles as the `IO`
/// passed to `run` (the TS `captureIO().io`).
pub struct CaptureIo {
    inner: BufferIo,
}

impl CaptureIo {
    /// Build a capturing IO. Environment is empty and colour is off by
    /// default so assertions do not depend on the machine.
    pub fn new() -> Self {
        CaptureIo {
            inner: BufferIo::new(HashMap::new(), false, false, None),
        }
    }

    /// Override the environment snapshot.
    pub fn with_env(mut self, env: HashMap<String, String>) -> Self {
        self.inner = BufferIo::new(
            env,
            self.inner.is_tty(),
            self.inner.color(),
            self.inner.columns(),
        );
        self
    }

    pub fn with_is_tty(mut self, is_tty: bool) -> Self {
        self.inner = BufferIo::new(
            self.inner.env().clone(),
            is_tty,
            self.inner.color(),
            self.inner.columns(),
        );
        self
    }

    pub fn with_color(mut self, color: bool) -> Self {
        self.inner = BufferIo::new(
            self.inner.env().clone(),
            self.inner.is_tty(),
            color,
            self.inner.columns(),
        );
        self
    }

    pub fn with_columns(mut self, columns: u16) -> Self {
        self.inner = BufferIo::new(
            self.inner.env().clone(),
            self.inner.is_tty(),
            self.inner.color(),
            Some(columns),
        );
        self
    }

    /// Everything written to standard output so far.
    pub fn stdout_text(&self) -> String {
        self.inner
            .out
            .lock()
            .expect("capture mutex poisoned")
            .clone()
    }

    /// Everything written to standard error so far.
    pub fn stderr_text(&self) -> String {
        self.inner
            .err
            .lock()
            .expect("capture mutex poisoned")
            .clone()
    }

    /// Drop what was captured, keeping the same IO object.
    pub fn reset(&self) {
        *self.inner.out.lock().expect("capture mutex poisoned") = String::new();
        *self.inner.err.lock().expect("capture mutex poisoned") = String::new();
    }

    /// The IO view of this capture.
    pub fn io(&self) -> &dyn Io {
        self
    }
}

impl Default for CaptureIo {
    fn default() -> Self {
        CaptureIo::new()
    }
}

impl Io for CaptureIo {
    fn stdout(&self, text: &str) {
        self.inner.stdout(text);
    }

    fn stderr(&self, text: &str) {
        self.inner.stderr(text);
    }

    fn env(&self) -> &HashMap<String, String> {
        self.inner.env()
    }

    fn is_tty(&self) -> bool {
        self.inner.is_tty()
    }

    fn color(&self) -> bool {
        self.inner.color()
    }

    fn columns(&self) -> Option<u16> {
        self.inner.columns()
    }
}

/// Build an `IO` that records instead of writing.
pub fn capture_io() -> CaptureIo {
    CaptureIo::new()
}

/// The outcome of running a CLI under a [`CaptureIo`].
pub struct RunResult {
    pub code: i32,
    pub stdout: String,
    pub stderr: String,
}

/// Run `argv` against `cli` with captured streams bundled into one result.
pub fn run_command(cli: &Cli, argv: &[String]) -> RunResult {
    let capture = CaptureIo::new();
    let code = cli.run(argv, &capture);
    RunResult {
        code,
        stdout: capture.stdout_text(),
        stderr: capture.stderr_text(),
    }
}
