//! Line-based text-entry prompts: `text`, `confirm`, `multiline`, `date`,
//! `number` and `password`.
//!
//! These read answers through the session's buffered line reader; the
//! key-driven list prompts live in `list.rs`.

use std::fmt;
use std::sync::Arc;

use super::{
    is_cancel_key, ControlKey, Key, PromptCancelledError, PromptError, PromptResult, PromptSession,
};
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
