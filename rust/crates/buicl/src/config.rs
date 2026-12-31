//! JSON configuration in the XDG location.
//!
//! The only module that touches the filesystem, mirroring
//! `@buicl/full/config`. JSON parsing and serialisation are hand-written to
//! keep the zero-dependency rule (TS relies on the platform `JSON`).

use std::collections::HashMap;
use std::fmt;
use std::path::{Component, Path, PathBuf};
use std::sync::Arc;

/// A configuration problem the user can fix: bad JSON, missing file, bad shape.
#[derive(Debug, Clone)]
pub struct ConfigError {
    message: String,
    /// The file the problem came from, when there is one.
    pub path: Option<String>,
    pub cause: Option<String>,
}

impl ConfigError {
    pub fn new(message: impl Into<String>) -> Self {
        ConfigError {
            message: message.into(),
            path: None,
            cause: None,
        }
    }

    pub fn with_path(message: impl Into<String>, path: impl Into<String>) -> Self {
        ConfigError {
            message: message.into(),
            path: Some(path.into()),
            cause: None,
        }
    }

    pub fn with_cause(
        message: impl Into<String>,
        path: impl Into<String>,
        cause: impl Into<String>,
    ) -> Self {
        ConfigError {
            message: message.into(),
            path: Some(path.into()),
            cause: Some(cause.into()),
        }
    }

    pub fn message(&self) -> &str {
        &self.message
    }
}

impl fmt::Display for ConfigError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for ConfigError {}

// --------------------------------------------------------------- JSON value

/// A JSON value. Objects keep declaration order; duplicate keys keep the
/// first position with the last value, matching `JSON.parse`.
#[derive(Debug, Clone, PartialEq)]
pub enum JsonValue {
    Null,
    Bool(bool),
    Number(f64),
    String(String),
    Array(Vec<JsonValue>),
    Object(Vec<(String, JsonValue)>),
}

impl JsonValue {
    pub fn get(&self, key: &str) -> Option<&JsonValue> {
        match self {
            JsonValue::Object(entries) => entries.iter().find(|(k, _)| k == key).map(|(_, v)| v),
            _ => None,
        }
    }

    pub fn as_object(&self) -> Option<&Vec<(String, JsonValue)>> {
        match self {
            JsonValue::Object(entries) => Some(entries),
            _ => None,
        }
    }

    pub fn as_array(&self) -> Option<&Vec<JsonValue>> {
        match self {
            JsonValue::Array(values) => Some(values),
            _ => None,
        }
    }

    pub fn as_str(&self) -> Option<&str> {
        match self {
            JsonValue::String(s) => Some(s),
            _ => None,
        }
    }

    pub fn as_f64(&self) -> Option<f64> {
        match self {
            JsonValue::Number(n) => Some(*n),
            _ => None,
        }
    }

    pub fn as_bool(&self) -> Option<bool> {
        match self {
            JsonValue::Bool(b) => Some(*b),
            _ => None,
        }
    }

    fn insert(&mut self, key: String, value: JsonValue) {
        if let JsonValue::Object(entries) = self {
            if let Some(existing) = entries.iter_mut().find(|(k, _)| *k == key) {
                existing.1 = value;
                return;
            }
            entries.push((key, value));
        }
    }
}

/// Conversion between a config type and [`JsonValue`], for typed loads.
pub trait JsonConfig: Sized {
    fn from_json(value: &JsonValue) -> Result<Self, String>;
    fn to_json(&self) -> JsonValue;
}

impl JsonConfig for JsonValue {
    fn from_json(value: &JsonValue) -> Result<Self, String> {
        Ok(value.clone())
    }
    fn to_json(&self) -> JsonValue {
        self.clone()
    }
}

impl JsonConfig for String {
    fn from_json(value: &JsonValue) -> Result<Self, String> {
        value
            .as_str()
            .map(ToString::to_string)
            .ok_or_else(|| "expected a string".to_string())
    }
    fn to_json(&self) -> JsonValue {
        JsonValue::String(self.clone())
    }
}

impl JsonConfig for bool {
    fn from_json(value: &JsonValue) -> Result<Self, String> {
        value
            .as_bool()
            .ok_or_else(|| "expected a boolean".to_string())
    }
    fn to_json(&self) -> JsonValue {
        JsonValue::Bool(*self)
    }
}

impl JsonConfig for i64 {
    fn from_json(value: &JsonValue) -> Result<Self, String> {
        value
            .as_f64()
            .filter(|n| n.fract() == 0.0)
            .map(|n| n as i64)
            .ok_or_else(|| "expected an integer".to_string())
    }
    fn to_json(&self) -> JsonValue {
        JsonValue::Number(*self as f64)
    }
}

impl JsonConfig for f64 {
    fn from_json(value: &JsonValue) -> Result<Self, String> {
        value
            .as_f64()
            .ok_or_else(|| "expected a number".to_string())
    }
    fn to_json(&self) -> JsonValue {
        JsonValue::Number(*self)
    }
}

// --------------------------------------------------------------- JSON parser

/// Hand-written JSON parser (strict grammar, like `JSON.parse`).
pub mod json {
    use super::JsonValue;

    pub fn parse(text: &str) -> Result<JsonValue, String> {
        let mut parser = Parser {
            chars: text.chars().collect(),
            pos: 0,
        };
        parser.skip_ws();
        let value = parser.value()?;
        parser.skip_ws();
        if parser.pos != parser.chars.len() {
            return Err(format!(
                "unexpected trailing content at offset {}",
                parser.pos
            ));
        }
        Ok(value)
    }

    struct Parser {
        chars: Vec<char>,
        pos: usize,
    }

    impl Parser {
        fn peek(&self) -> Option<char> {
            self.chars.get(self.pos).copied()
        }

        fn next(&mut self) -> Option<char> {
            let ch = self.peek();
            if ch.is_some() {
                self.pos += 1;
            }
            ch
        }

        fn skip_ws(&mut self) {
            while matches!(self.peek(), Some(' ' | '\t' | '\n' | '\r')) {
                self.pos += 1;
            }
        }

        fn value(&mut self) -> Result<JsonValue, String> {
            match self.peek() {
                Some('{') => self.object(),
                Some('[') => self.array(),
                Some('"') => Ok(JsonValue::String(self.string()?)),
                Some('t') => self.literal("true", JsonValue::Bool(true)),
                Some('f') => self.literal("false", JsonValue::Bool(false)),
                Some('n') => self.literal("null", JsonValue::Null),
                Some('-' | '0'..='9') => self.number(),
                Some(ch) => Err(format!(
                    "unexpected character '{ch}' at offset {}",
                    self.pos
                )),
                None => Err("unexpected end of input".to_string()),
            }
        }

        fn literal(&mut self, word: &str, value: JsonValue) -> Result<JsonValue, String> {
            for expected in word.chars() {
                if self.next() != Some(expected) {
                    return Err(format!("invalid literal at offset {}", self.pos));
                }
            }
            Ok(value)
        }

        fn object(&mut self) -> Result<JsonValue, String> {
            self.next(); // {
            let mut object = JsonValue::Object(Vec::new());
            self.skip_ws();
            if self.peek() == Some('}') {
                self.next();
                return Ok(object);
            }
            loop {
                self.skip_ws();
                if self.peek() != Some('"') {
                    return Err(format!("expected object key at offset {}", self.pos));
                }
                let key = self.string()?;
                self.skip_ws();
                if self.next() != Some(':') {
                    return Err(format!("expected ':' at offset {}", self.pos));
                }
                self.skip_ws();
                let value = self.value()?;
                object.insert(key, value);
                self.skip_ws();
                match self.next() {
                    Some(',') => continue,
                    Some('}') => break,
                    _ => return Err(format!("expected ',' or '}}' at offset {}", self.pos)),
                }
            }
            Ok(object)
        }

        fn array(&mut self) -> Result<JsonValue, String> {
            self.next(); // [
            let mut values = Vec::new();
            self.skip_ws();
            if self.peek() == Some(']') {
                self.next();
                return Ok(JsonValue::Array(values));
            }
            loop {
                self.skip_ws();
                values.push(self.value()?);
                self.skip_ws();
                match self.next() {
                    Some(',') => continue,
                    Some(']') => break,
                    _ => return Err(format!("expected ',' or ']' at offset {}", self.pos)),
                }
            }
            Ok(JsonValue::Array(values))
        }

        fn string(&mut self) -> Result<String, String> {
            self.next(); // opening quote
            let mut out = String::new();
            loop {
                match self.next() {
                    None => return Err("unterminated string".to_string()),
                    Some('"') => break,
                    Some('\\') => match self.next() {
                        Some('"') => out.push('"'),
                        Some('\\') => out.push('\\'),
                        Some('/') => out.push('/'),
                        Some('b') => out.push('\u{8}'),
                        Some('f') => out.push('\u{c}'),
                        Some('n') => out.push('\n'),
                        Some('r') => out.push('\r'),
                        Some('t') => out.push('\t'),
                        Some('u') => {
                            let first = self.hex4()?;
                            if (0xd800..0xdc00).contains(&first) {
                                // High surrogate: a low one must follow.
                                if self.next() != Some('\\') || self.next() != Some('u') {
                                    return Err("lone surrogate in string".to_string());
                                }
                                let second = self.hex4()?;
                                if !(0xdc00..0xe000).contains(&second) {
                                    return Err("invalid surrogate pair in string".to_string());
                                }
                                let cp = 0x10000
                                    + (((first - 0xd800) as u32) << 10)
                                    + (second - 0xdc00) as u32;
                                out.push(char::from_u32(cp).ok_or("invalid code point")?);
                            } else if (0xdc00..0xe000).contains(&first) {
                                return Err("lone surrogate in string".to_string());
                            } else {
                                out.push(char::from_u32(first as u32).ok_or("invalid code point")?);
                            }
                        }
                        _ => return Err(format!("invalid escape at offset {}", self.pos)),
                    },
                    Some(ch) if (ch as u32) < 0x20 => {
                        return Err("control character in string".to_string());
                    }
                    Some(ch) => out.push(ch),
                }
            }
            Ok(out)
        }

        fn hex4(&mut self) -> Result<u16, String> {
            let mut value: u16 = 0;
            for _ in 0..4 {
                let digit = self
                    .next()
                    .and_then(|c| c.to_digit(16))
                    .ok_or_else(|| format!("invalid \\u escape at offset {}", self.pos))?;
                value = value * 16 + digit as u16;
            }
            Ok(value)
        }

        fn number(&mut self) -> Result<JsonValue, String> {
            let start = self.pos;
            if self.peek() == Some('-') {
                self.next();
            }
            match self.peek() {
                Some('0') => {
                    self.next();
                }
                Some('1'..='9') => {
                    while matches!(self.peek(), Some('0'..='9')) {
                        self.next();
                    }
                }
                _ => return Err(format!("invalid number at offset {start}")),
            }
            if self.peek() == Some('.') {
                self.next();
                if !matches!(self.peek(), Some('0'..='9')) {
                    return Err(format!("invalid number at offset {}", self.pos));
                }
                while matches!(self.peek(), Some('0'..='9')) {
                    self.next();
                }
            }
            if matches!(self.peek(), Some('e' | 'E')) {
                self.next();
                if matches!(self.peek(), Some('+' | '-')) {
                    self.next();
                }
                if !matches!(self.peek(), Some('0'..='9')) {
                    return Err(format!("invalid number at offset {}", self.pos));
                }
                while matches!(self.peek(), Some('0'..='9')) {
                    self.next();
                }
            }
            let text: String = self.chars[start..self.pos].iter().collect();
            text.parse::<f64>()
                .map(JsonValue::Number)
                .map_err(|_| format!("invalid number at offset {start}"))
        }
    }

    /// Serialise like `JSON.stringify(value, null, indent)`.
    pub fn stringify(value: &JsonValue, indent: Option<usize>) -> String {
        // Match the JS indent coercion: below 1 means compact, and the number
        // of spaces is clamped to 10.
        let indent = match indent {
            Some(n) if n >= 1 => Some(n.min(10)),
            _ => None,
        };
        let mut out = String::new();
        write_value(value, indent, 0, &mut out);
        out
    }

    fn write_value(value: &JsonValue, indent: Option<usize>, level: usize, out: &mut String) {
        match value {
            JsonValue::Null => out.push_str("null"),
            JsonValue::Bool(b) => out.push_str(if *b { "true" } else { "false" }),
            // JSON has no Infinity/NaN: JSON.stringify emits `null` for them.
            JsonValue::Number(n) if !n.is_finite() => out.push_str("null"),
            JsonValue::Number(n) => out.push_str(&crate::util::js_format_number(*n)),
            JsonValue::String(s) => out.push_str(&crate::util::json_stringify(s)),
            JsonValue::Array(items) => {
                if items.is_empty() {
                    out.push_str("[]");
                    return;
                }
                out.push('[');
                for (i, item) in items.iter().enumerate() {
                    if i > 0 {
                        out.push(',');
                    }
                    if let Some(n) = indent {
                        out.push('\n');
                        out.push_str(&" ".repeat(n * (level + 1)));
                    }
                    write_value(item, indent, level + 1, out);
                }
                if let Some(n) = indent {
                    out.push('\n');
                    out.push_str(&" ".repeat(n * level));
                }
                out.push(']');
            }
            JsonValue::Object(entries) => {
                if entries.is_empty() {
                    out.push_str("{}");
                    return;
                }
                out.push('{');
                for (i, (key, item)) in entries.iter().enumerate() {
                    if i > 0 {
                        out.push(',');
                    }
                    if let Some(n) = indent {
                        out.push('\n');
                        out.push_str(&" ".repeat(n * (level + 1)));
                    }
                    out.push_str(&crate::util::json_stringify(key));
                    out.push(':');
                    if indent.is_some() {
                        out.push(' ');
                    }
                    write_value(item, indent, level + 1, out);
                }
                if let Some(n) = indent {
                    out.push('\n');
                    out.push_str(&" ".repeat(n * level));
                }
                out.push('}');
            }
        }
    }
}

/// Parse JSON text, like `JSON.parse` (error text is our own; TS surfaces
/// the host parser's message).
pub fn parse_json(text: &str) -> Result<JsonValue, String> {
    json::parse(text)
}

/// Serialise like `JSON.stringify(value, null, indent)`; `indent` is the
/// number of spaces per level, or `None` for compact output.
pub fn stringify_json(value: &JsonValue, indent: Option<usize>) -> String {
    json::stringify(value, indent)
}

// --------------------------------------------------------------- merge

/// True for a JSON object, as opposed to an array, null or a scalar.
pub fn is_plain_object(value: &JsonValue) -> bool {
    matches!(value, JsonValue::Object(_))
}

/// Fill in defaults the file did not set, recursing into nested objects.
///
/// Arrays and scalars from the file replace defaults wholesale.
pub fn merge_defaults(defaults: &JsonValue, value: &JsonValue) -> JsonValue {
    if !is_plain_object(defaults) || !is_plain_object(value) {
        return value.clone();
    }
    let mut merged = defaults.clone();
    let JsonValue::Object(value_entries) = value else {
        unreachable!()
    };
    for (key, nested) in value_entries {
        let owned = defaults.get(key);
        if key == "__proto__" && owned.is_none() {
            continue;
        }
        let next = match owned {
            Some(existing) => merge_defaults(existing, nested),
            None => nested.clone(),
        };
        merged.insert(key.clone(), next);
    }
    merged
}

/// Recursively drop `__proto__` own keys from parsed data.
pub fn strip_proto_keys(value: &JsonValue) -> JsonValue {
    match value {
        JsonValue::Array(items) => JsonValue::Array(items.iter().map(strip_proto_keys).collect()),
        JsonValue::Object(entries) => JsonValue::Object(
            entries
                .iter()
                .filter(|(k, _)| k != "__proto__")
                .map(|(k, v)| (k.clone(), strip_proto_keys(v)))
                .collect(),
        ),
        other => other.clone(),
    }
}

/// Paths to every scalar or array leaf of a JSON value.
fn leaf_paths(value: &JsonValue, path: &mut Vec<String>, out: &mut Vec<Vec<String>>) {
    if let JsonValue::Object(entries) = value {
        if !entries.is_empty() {
            for (key, nested) in entries {
                path.push(key.clone());
                leaf_paths(nested, path, out);
                path.pop();
            }
            return;
        }
    }
    if !path.is_empty() {
        out.push(path.clone());
    }
}

/// One key segment as it appears in an environment variable: camelCase to UPPER_SNAKE.
fn env_segment(segment: &str) -> String {
    let chars: Vec<char> = segment.chars().collect();
    let mut spaced = String::new();
    for (i, ch) in chars.iter().enumerate() {
        if ch.is_ascii_uppercase()
            && i > 0
            && (chars[i - 1].is_ascii_lowercase() || chars[i - 1].is_ascii_digit())
        {
            spaced.push('_');
        }
        spaced.push(*ch);
    }
    let mut out = String::new();
    for ch in spaced.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_uppercase());
        } else if !out.ends_with('_') {
            out.push('_');
        }
    }
    // No trimming: the TS port keeps leading/trailing underscores produced by
    // non-alphanumeric key segments, e.g. `_private` -> `_PRIVATE`.
    out
}

/// Replace one path in a JSON tree without mutating the original.
fn set_path(value: &JsonValue, path: &[String], next: JsonValue) -> JsonValue {
    if path.is_empty() {
        return next;
    }
    let Some(head) = path.first() else {
        return value.clone();
    };
    if !is_plain_object(value) {
        return value.clone();
    }
    let existing = value.get(head).cloned().unwrap_or(JsonValue::Null);
    let mut out = value.clone();
    out.insert(head.clone(), set_path(&existing, &path[1..], next));
    out
}

/// Apply environment overrides to a config object.
///
/// Only keys already present in `data` are overridden: `PREFIX_UI__COLOR`
/// maps to `ui.color` (`__` nests, camelCase becomes UPPER_SNAKE). Values
/// are parsed as JSON when possible, so `true`, `1` and `[1,2]` keep their
/// type. Unknown variables are ignored.
pub fn apply_env_overrides(
    data: &JsonValue,
    prefix: &str,
    env: &HashMap<String, String>,
) -> JsonValue {
    if !is_plain_object(data) {
        return data.clone();
    }
    let mut paths: Vec<Vec<String>> = Vec::new();
    leaf_paths(data, &mut Vec::new(), &mut paths);

    let mut result = data.clone();
    for path in &paths {
        let segments: Vec<String> = path.iter().map(|s| env_segment(s)).collect();
        let key = format!("{prefix}_{}", segments.join("__"));
        let Some(raw) = env.get(&key) else { continue };
        let parsed = json::parse(raw).unwrap_or_else(|_| JsonValue::String(raw.clone()));
        result = set_path(&result, path, parsed);
    }
    result
}

// --------------------------------------------------------------- paths

fn process_env(overridden: &Option<HashMap<String, String>>) -> HashMap<String, String> {
    match overridden {
        Some(env) => env.clone(),
        None => std::env::vars().collect(),
    }
}

fn homedir(env: &HashMap<String, String>) -> PathBuf {
    if let Some(home) = env.get("HOME").filter(|h| !h.is_empty()) {
        return PathBuf::from(home);
    }
    if let Some(profile) = env.get("USERPROFILE").filter(|h| !h.is_empty()) {
        return PathBuf::from(profile);
    }
    PathBuf::from("")
}

/// Options shared by the path helpers.
#[derive(Debug, Clone, Default)]
pub struct ConfigPathOptions {
    pub env: Option<HashMap<String, String>>,
    pub home: Option<String>,
}

impl ConfigPathOptions {
    pub fn new() -> Self {
        ConfigPathOptions::default()
    }

    pub fn env(mut self, env: HashMap<String, String>) -> Self {
        self.env = Some(env);
        self
    }

    pub fn home(mut self, home: impl Into<String>) -> Self {
        self.home = Some(home.into());
        self
    }
}

/// Reject app names that would escape or mangle the config directory.
pub fn assert_app_name(app: &str) -> Result<(), ConfigError> {
    let mut chars = app.chars();
    let valid = matches!(chars.next(), Some(c) if c.is_ascii_alphanumeric())
        && chars.all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'));
    if !valid {
        return Err(ConfigError::new(format!("invalid app name '{app}'")));
    }
    Ok(())
}

/// The per-user config root, following XDG (a relative value is ignored).
fn user_config_root(options: &ConfigPathOptions) -> PathBuf {
    let env = process_env(&options.env);
    let home = match &options.home {
        Some(home) => PathBuf::from(home),
        None => homedir(&env),
    };
    match env.get("XDG_CONFIG_HOME") {
        Some(configured) if !configured.is_empty() && Path::new(configured).is_absolute() => {
            PathBuf::from(configured)
        }
        _ => home.join(".config"),
    }
}

/// Every XDG config root, user first.
pub fn config_roots(options: &ConfigPathOptions) -> Vec<PathBuf> {
    let env = process_env(&options.env);
    let mut roots = vec![user_config_root(options)];
    let delimiter = if cfg!(windows) { ';' } else { ':' };
    let system: Vec<String> = match env.get("XDG_CONFIG_DIRS") {
        None => vec!["/etc/xdg".to_string()],
        Some(configured) if configured.is_empty() => vec!["/etc/xdg".to_string()],
        Some(configured) => configured
            .split(delimiter)
            .map(ToString::to_string)
            .collect(),
    };
    for directory in system {
        if !directory.is_empty() && Path::new(&directory).is_absolute() {
            let candidate = PathBuf::from(directory);
            if !roots.contains(&candidate) {
                roots.push(candidate);
            }
        }
    }
    roots
}

/// The per-user XDG path for an app's config file.
pub fn config_path(app: &str, options: &ConfigPathOptions) -> PathBuf {
    user_config_root(options).join(app).join("config.json")
}

/// Every candidate config file, in lookup order: user, then system directories.
pub fn config_paths(app: &str, options: &ConfigPathOptions) -> Vec<PathBuf> {
    config_roots(options)
        .iter()
        .map(|root| root.join(app).join("config.json"))
        .collect()
}

/// Lexically resolve a path against `cwd` when relative (like `path.resolve`
/// without touching the filesystem), normalising `.` and `..` segments.
fn resolve_against(cwd: &Path, path: &Path) -> PathBuf {
    let joined = if path.is_absolute() {
        path.to_path_buf()
    } else {
        cwd.join(path)
    };
    let mut out = PathBuf::new();
    for component in joined.components() {
        match component {
            Component::CurDir => {}
            Component::ParentDir => {
                out.pop();
            }
            other => out.push(other.as_os_str()),
        }
    }
    if out.as_os_str().is_empty() {
        out.push(".");
    }
    out
}

/// Search a directory and its ancestors for a file.
pub fn find_up(name: &str, from: Option<&Path>) -> Option<PathBuf> {
    let cwd = std::env::current_dir().ok()?;
    let start = from.unwrap_or(&cwd);
    let mut directory = resolve_against(&cwd, start);
    loop {
        let candidate = directory.join(name);
        if candidate.exists() {
            return Some(candidate);
        }
        directory = directory.parent()?.to_path_buf();
    }
}

/// Where a config file is expected: the path plus whether it was explicit.
#[derive(Debug, Clone, Default)]
pub struct ConfigLocation {
    pub app: String,
    /// Explicit file; relative paths resolve against `cwd`.
    pub file: Option<PathBuf>,
    pub env: Option<HashMap<String, String>>,
    pub cwd: Option<PathBuf>,
    pub home: Option<String>,
}

impl ConfigLocation {
    pub fn new(app: impl Into<String>) -> Self {
        ConfigLocation {
            app: app.into(),
            ..Default::default()
        }
    }

    pub fn file(mut self, file: impl Into<PathBuf>) -> Self {
        self.file = Some(file.into());
        self
    }

    pub fn env(mut self, env: HashMap<String, String>) -> Self {
        self.env = Some(env);
        self
    }

    pub fn cwd(mut self, cwd: impl Into<PathBuf>) -> Self {
        self.cwd = Some(cwd.into());
        self
    }

    pub fn home(mut self, home: impl Into<String>) -> Self {
        self.home = Some(home.into());
        self
    }
}

/// Resolve the config file for an app: an explicit `file` wins; otherwise
/// the XDG path is used. Shared by loading and saving so both agree.
pub fn resolve_config_path(options: &ConfigLocation) -> (PathBuf, bool) {
    if let Some(file) = &options.file {
        let cwd = options
            .cwd
            .clone()
            .or_else(|| std::env::current_dir().ok())
            .unwrap_or_else(|| PathBuf::from("."));
        return (resolve_against(&cwd, file), true);
    }
    let path_options = ConfigPathOptions {
        env: options.env.clone(),
        home: options.home.clone(),
    };
    (config_path(&options.app, &path_options), false)
}

// --------------------------------------------------------------- load

/// Where to look, and how to check what was found.
pub struct LoadConfigOptions<T> {
    /// Directory name under the config root, e.g. `otenki`.
    pub app: String,
    /// Explicit file; relative paths resolve against `cwd`. Must exist.
    pub file: Option<PathBuf>,
    pub env: Option<HashMap<String, String>>,
    /// Prefix for environment overrides, e.g. `"OTENKI"`.
    pub env_prefix: Option<String>,
    pub cwd: Option<PathBuf>,
    /// Overrides `$HOME`; useful in tests.
    pub home: Option<String>,
    /// Values filled in for keys the file does not set.
    pub defaults: Option<T>,
    /// Check and narrow the parsed value; return `Err` to reject it.
    pub validate: Option<Arc<dyn Fn(&JsonValue, &str) -> Result<T, ConfigError> + Send + Sync>>,
}

impl<T> LoadConfigOptions<T> {
    pub fn new(app: impl Into<String>) -> Self {
        LoadConfigOptions {
            app: app.into(),
            file: None,
            env: None,
            env_prefix: None,
            cwd: None,
            home: None,
            defaults: None,
            validate: None,
        }
    }

    pub fn file(mut self, file: impl Into<PathBuf>) -> Self {
        self.file = Some(file.into());
        self
    }

    pub fn env(mut self, env: HashMap<String, String>) -> Self {
        self.env = Some(env);
        self
    }

    pub fn env_prefix(mut self, prefix: impl Into<String>) -> Self {
        self.env_prefix = Some(prefix.into());
        self
    }

    pub fn cwd(mut self, cwd: impl Into<PathBuf>) -> Self {
        self.cwd = Some(cwd.into());
        self
    }

    pub fn home(mut self, home: impl Into<String>) -> Self {
        self.home = Some(home.into());
        self
    }

    pub fn defaults(mut self, defaults: T) -> Self {
        self.defaults = Some(defaults);
        self
    }

    pub fn validate<F>(mut self, validate: F) -> Self
    where
        F: Fn(&JsonValue, &str) -> Result<T, ConfigError> + Send + Sync + 'static,
    {
        self.validate = Some(Arc::new(validate));
        self
    }
}

/// What was loaded, and from where.
pub struct ConfigSource<T> {
    /// The file read, or `None` when nothing existed.
    pub path: Option<PathBuf>,
    pub data: T,
}

/// Read an app's JSON config, or fall back to `defaults`.
///
/// Order: an explicit `file` if given (and it must exist), otherwise the
/// user XDG path, then system directories. An absent file is not an error;
/// a malformed one is. Both the file and the defaults path go through env
/// overrides and validation, so an env override cannot smuggle an
/// unvalidated default through.
pub fn load_config<T: JsonConfig>(
    options: LoadConfigOptions<T>,
) -> Result<ConfigSource<T>, ConfigError> {
    assert_app_name(&options.app)?;
    let env = process_env(&options.env);

    let env_overrides = |value: &JsonValue| -> Result<JsonValue, ConfigError> {
        let Some(prefix) = &options.env_prefix else {
            return Ok(value.clone());
        };
        let mut chars = prefix.chars();
        let valid = matches!(chars.next(), Some(c) if c.is_ascii_alphabetic())
            && chars.all(|c| c.is_ascii_alphanumeric() || c == '_');
        if !valid {
            return Err(ConfigError::new(format!("invalid env prefix '{prefix}'")));
        }
        Ok(apply_env_overrides(value, prefix, &env))
    };

    let location = resolve_config_path(&ConfigLocation {
        app: options.app.clone(),
        file: options.file.clone(),
        env: Some(env.clone()),
        cwd: options.cwd.clone(),
        home: options.home.clone(),
    });
    let candidates: Vec<PathBuf> = if location.1 {
        vec![location.0.clone()]
    } else {
        let path_options = ConfigPathOptions {
            env: Some(env.clone()),
            home: options.home.clone(),
        };
        config_paths(&options.app, &path_options)
    };
    let fallback = candidates
        .first()
        .cloned()
        .unwrap_or_else(|| location.0.clone());
    let found = candidates
        .iter()
        .find(|candidate| candidate.exists())
        .cloned();

    let finalize =
        |source: Option<PathBuf>, value: JsonValue| -> Result<ConfigSource<T>, ConfigError> {
            let data = env_overrides(&value)?;
            if let Some(validate) = &options.validate {
                let path_text = source
                    .as_ref()
                    .map(|p| p.display().to_string())
                    .unwrap_or_else(|| fallback.display().to_string());
                return match validate(&data, &path_text) {
                    Ok(typed) => Ok(ConfigSource {
                        path: source,
                        data: typed,
                    }),
                    Err(mut error) => {
                        if error.path.is_none() {
                            error.path = Some(path_text);
                        }
                        Err(error)
                    }
                };
            }
            let typed = T::from_json(&data).map_err(|detail| {
                let path_text = source
                    .as_ref()
                    .map(|p| p.display().to_string())
                    .unwrap_or_else(|| fallback.display().to_string());
                ConfigError::with_cause(detail, path_text, "from_json")
            })?;
            Ok(ConfigSource {
                path: source,
                data: typed,
            })
        };

    let Some(path) = found else {
        if location.1 {
            let shown = fallback.display();
            return Err(ConfigError::with_path(
                format!("config file not found: {shown}"),
                shown.to_string(),
            ));
        }
        let value = match &options.defaults {
            Some(defaults) => defaults.to_json(),
            None => JsonValue::Object(Vec::new()),
        };
        return finalize(None, value);
    };

    let text = std::fs::read_to_string(&path).map_err(|e| {
        ConfigError::with_cause(
            format!("cannot read config file: {}", path.display()),
            path.display().to_string(),
            e.to_string(),
        )
    })?;

    let mut parsed = JsonValue::Object(Vec::new());
    if !text.trim().is_empty() {
        parsed = json::parse(&text).map_err(|detail| {
            ConfigError::with_cause(
                format!("invalid JSON in {}: {detail}", path.display()),
                path.display().to_string(),
                detail,
            )
        })?;
    }

    let mut data = strip_proto_keys(&parsed);
    if let Some(defaults) = &options.defaults {
        let defaults_json = defaults.to_json();
        if is_plain_object(&defaults_json) && is_plain_object(&data) {
            data = merge_defaults(&defaults_json, &data);
        }
    }

    finalize(Some(path), data)
}

// --------------------------------------------------------------- save

/// Indentation for `save_config`: compact, or N spaces.
#[derive(Debug, Clone, Copy, Default)]
pub enum Pretty {
    /// Two spaces (the default).
    #[default]
    Two,
    Compact,
    Spaces(usize),
}

/// What to write, and where.
pub struct SaveConfigOptions<T> {
    pub location: ConfigLocation,
    pub data: T,
    pub pretty: Pretty,
    /// Merge over the existing file instead of replacing it.
    pub merge: bool,
}

impl<T> SaveConfigOptions<T> {
    pub fn new(app: impl Into<String>, data: T) -> Self {
        SaveConfigOptions {
            location: ConfigLocation::new(app),
            data,
            pretty: Pretty::Two,
            merge: false,
        }
    }

    pub fn file(mut self, file: impl Into<PathBuf>) -> Self {
        self.location.file = Some(file.into());
        self
    }

    pub fn merge(mut self, merge: bool) -> Self {
        self.merge = merge;
        self
    }

    pub fn pretty(mut self, pretty: Pretty) -> Self {
        self.pretty = pretty;
        self
    }
}

/// Write an app's JSON config, creating the directory if needed.
///
/// The write is atomic (temp file plus rename), so a crash never leaves a
/// half-written config behind. Returns the path written.
pub fn save_config<T: JsonConfig>(options: SaveConfigOptions<T>) -> Result<PathBuf, ConfigError> {
    assert_app_name(&options.location.app)?;
    let (path, _explicit) = resolve_config_path(&options.location);
    let indent = match options.pretty {
        Pretty::Two => Some(2),
        Pretty::Compact => None,
        Pretty::Spaces(n) => Some(n),
    };

    let mut data = options.data.to_json();
    if options.merge && path.exists() {
        let text = std::fs::read_to_string(&path).map_err(|e| {
            ConfigError::with_cause(
                format!("invalid JSON in {}", path.display()),
                path.display().to_string(),
                e.to_string(),
            )
        })?;
        let existing = if text.trim().is_empty() {
            JsonValue::Object(Vec::new())
        } else {
            json::parse(&text).map_err(|e| {
                ConfigError::with_cause(
                    format!("invalid JSON in {}", path.display()),
                    path.display().to_string(),
                    e,
                )
            })?
        };
        if is_plain_object(&existing) && is_plain_object(&data) {
            data = merge_defaults(&existing, &data);
        }
    }

    let json_text = json::stringify(&data, indent);
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let temporary = path.with_extension(format!("json.{}.{millis}.tmp", std::process::id()));
    // `with_extension` on `config.json` yields `config.json.<pid>.<ms>.tmp`,
    // matching the TS `${path}.${pid}.${now}.tmp` shape.
    let write_result = (|| -> std::io::Result<()> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::write(&temporary, format!("{json_text}\n"))?;
        std::fs::rename(&temporary, &path)
    })();
    if let Err(error) = write_result {
        let _ = std::fs::remove_file(&temporary);
        return Err(ConfigError::with_cause(
            format!("cannot write config file: {}", path.display()),
            path.display().to_string(),
            error.to_string(),
        ));
    }

    Ok(path)
}

/// Whether a config file already exists for an app.
pub fn config_exists(options: &ConfigLocation) -> bool {
    resolve_config_path(options).0.exists()
}

use std::time::{SystemTime, UNIX_EPOCH};
