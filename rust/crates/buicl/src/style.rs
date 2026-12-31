//! ANSI styling, gated by one boolean so output stays clean when piped.

use std::collections::HashMap;

fn sgr(code: u32, text: &str) -> String {
    format!("\u{1b}[{code}m{text}\u{1b}[0m")
}

/// Styling functions bound to an on/off switch.
#[derive(Debug, Clone, Copy)]
pub struct Painter {
    pub enabled: bool,
}

impl Painter {
    fn wrap(&self, code: u32, text: &str) -> String {
        if self.enabled {
            sgr(code, text)
        } else {
            text.to_string()
        }
    }

    pub fn bold(&self, text: &str) -> String {
        self.wrap(1, text)
    }

    pub fn dim(&self, text: &str) -> String {
        self.wrap(2, text)
    }

    pub fn italic(&self, text: &str) -> String {
        self.wrap(3, text)
    }

    pub fn red(&self, text: &str) -> String {
        self.wrap(31, text)
    }

    pub fn green(&self, text: &str) -> String {
        self.wrap(32, text)
    }

    pub fn yellow(&self, text: &str) -> String {
        self.wrap(33, text)
    }

    pub fn cyan(&self, text: &str) -> String {
        self.wrap(36, text)
    }
}

/// Build a palette. With `enabled: false` every function is the identity, so
/// the same rendering code serves terminals and pipes.
pub fn create_painter(enabled: bool) -> Painter {
    Painter { enabled }
}

/// Decide whether colour is wanted: `FORCE_COLOR` wins, then `NO_COLOR`,
/// then `TERM=dumb`, then whether standard output is a terminal.
pub fn detect_color(env: &HashMap<String, String>, is_tty: bool) -> bool {
    if let Some(force) = env.get("FORCE_COLOR") {
        if !force.is_empty() {
            return force != "0";
        }
    }
    if let Some(no_color) = env.get("NO_COLOR") {
        if !no_color.is_empty() {
            return false;
        }
    }
    if env.get("TERM").map(String::as_str) == Some("dumb") {
        return false;
    }
    is_tty
}
