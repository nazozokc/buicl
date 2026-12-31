//! Small helpers shared by the parser, the help renderer and the CLI builder.

use crate::arg::{ArgSpec, Deprecated};

/// `dryRun` -> `dry-run`: the flag spelling of a spec key.
pub fn kebab(name: &str) -> String {
    let mut out = String::with_capacity(name.len() + 4);
    for ch in name.chars() {
        if ch.is_ascii_uppercase() {
            out.push('-');
            out.push(ch.to_ascii_lowercase());
        } else {
            out.push(ch);
        }
    }
    out
}

/// True when an option may repeat. Booleans and counters never do.
pub fn is_repeated(spec: &ArgSpec) -> bool {
    !matches!(
        spec.kind,
        crate::arg::ArgKind::Boolean | crate::arg::ArgKind::Count
    ) && spec.multiple
}

/// True when an option takes no value: booleans and counters.
pub fn is_switch(spec: &ArgSpec) -> bool {
    matches!(
        spec.kind,
        crate::arg::ArgKind::Boolean | crate::arg::ArgKind::Count
    )
}

/// Environment variable names an option falls back to, in order.
pub fn env_names(spec: &ArgSpec) -> &[String] {
    &spec.env
}

/// `--flag` or `-f, --flag`, the label used in help listings.
pub fn flag_label(key: &str, spec: &ArgSpec) -> String {
    let long = format!("--{}", kebab(key));
    let base = match spec.short {
        Some(short) => format!("-{short}, {long}"),
        None => long,
    };
    if spec.kind == crate::arg::ArgKind::Custom {
        let placeholder = spec.placeholder.as_deref().unwrap_or("value");
        return format!("{base} <{placeholder}>");
    }
    base
}

/// Flatten and strip text that came from outside (argv, a config file, an API
/// response) before it reaches a terminal.
///
/// Newlines become spaces so a crafted value cannot forge extra log lines, and
/// a bare carriage return cannot overwrite the line that is already there.
pub fn sanitize(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(ch) = chars.next() {
        match ch {
            '\r' | '\n' => {
                out.push(' ');
                while matches!(chars.peek(), Some('\r' | '\n')) {
                    chars.next();
                }
            }
            c if is_control_to_strip(c) => {}
            c => out.push(c),
        }
    }
    out
}

fn is_control_to_strip(ch: char) -> bool {
    let cp = ch as u32;
    // C0 except tab/newline/CR (handled above; tab is kept by the TS regex too),
    // DEL and C1 controls.
    (cp < 0x20 && ch != '\t') || (0x7f..=0x9f).contains(&cp)
}

/// True when a token can be consumed as an option value: anything that does not
/// look like a flag, plus negative numbers so `--lat -33.86` keeps working.
pub fn is_value_like(token: &str) -> bool {
    if token == "-" || !token.starts_with('-') {
        return true;
    }
    let mut chars = token.chars();
    chars.next();
    match chars.next() {
        Some(c) if c.is_ascii_digit() => true,
        Some('.') => matches!(chars.next(), Some(c) if c.is_ascii_digit()),
        _ => false,
    }
}

/// Length in UTF-16 code units, matching JavaScript's `String.length`.
pub fn utf16_len(text: &str) -> usize {
    text.encode_utf16().count()
}

/// Whether `c` is whitespace JavaScript's `String.prototype.trim` and
/// `Number()` skip.
///
/// This is the ECMAScript `WhiteSpace` + `LineTerminator` set. It deliberately
/// differs from [`char::is_whitespace`]: U+0085 (NEL) is *not* included by JS,
/// while U+FEFF (BOM / ZWNBSP) and the Unicode space separators are.
pub fn is_js_space(c: char) -> bool {
    matches!(
        c,
        '\u{0009}'
            | '\u{000A}'
            | '\u{000B}'
            | '\u{000C}'
            | '\u{000D}'
            | '\u{0020}'
            | '\u{00A0}'
            | '\u{1680}'
            | '\u{2028}'
            | '\u{2029}'
            | '\u{202F}'
            | '\u{205F}'
            | '\u{3000}'
            | '\u{FEFF}'
    ) || ('\u{2000}'..='\u{200A}').contains(&c)
}

/// Trim both ends with [`is_js_space`], matching `String.prototype.trim`.
pub fn js_trim(text: &str) -> &str {
    let start = text
        .char_indices()
        .find(|(_, c)| !is_js_space(*c))
        .map(|(i, _)| i)
        .unwrap_or(text.len());
    let end = text
        .char_indices()
        .rfind(|(_, c)| !is_js_space(*c))
        .map(|(i, c)| i + c.len_utf8())
        .unwrap_or(start);
    &text[start..end]
}

/// Whether the text is empty or consists solely of JS whitespace.
pub fn js_is_blank(text: &str) -> bool {
    text.chars().all(is_js_space)
}

/// Parse a number with JavaScript `Number()` semantics.
///
/// Differs from Rust's `f64::from_str` in accepting `0x`/`0b`/`0o` literals,
/// `Infinity` spellings and the empty string (0). Returns `NaN` for input JS
/// would reject; callers check finiteness like the TS code does.
pub fn js_number(text: &str) -> f64 {
    let trimmed = js_trim(text);
    if trimmed.is_empty() {
        return 0.0;
    }
    match trimmed {
        "Infinity" | "+Infinity" => return f64::INFINITY,
        "-Infinity" => return f64::NEG_INFINITY,
        _ => {}
    }
    let lower = trimmed.to_ascii_lowercase();
    for (prefix, radix) in [("0x", 16u32), ("0b", 2), ("0o", 8)] {
        if let Some(digits) = lower.strip_prefix(prefix) {
            if digits.is_empty() {
                return f64::NAN;
            }
            // `from_str_radix` would accept a sign inside the digits, which
            // Number() rejects: `0x-10` is NaN, not -16.
            return match i64::from_str_radix(digits, radix) {
                Ok(n) if !lower.starts_with('-') && !digits.starts_with(['+', '-']) => n as f64,
                _ => f64::NAN,
            };
        }
    }
    // Rust's parser covers the decimal forms JS accepts here; anything else
    // (including signed radix literals) is NaN, matching a failed Number().
    trimmed.parse::<f64>().unwrap_or(f64::NAN)
}

/// Format a finite number the way JavaScript's `String(number)` does for the
/// values that appear in help and error messages: integers without a decimal
/// point, small decimals plain, and exponent notation outside the plain range.
pub fn js_format_number(value: f64) -> String {
    if value == 0.0 {
        return "0".to_string();
    }
    if !value.is_finite() {
        return if value.is_nan() {
            "NaN".to_string()
        } else if value > 0.0 {
            "Infinity".to_string()
        } else {
            "-Infinity".to_string()
        };
    }
    let abs = value.abs();
    // JS switches to exponent form below 1e-6 and from 1e21 up; inside that
    // window `Display`'s plain shortest form matches String(value).
    if (1e-6..1e21).contains(&abs) {
        if value == value.trunc() && abs < 1e15 {
            return format!("{}", value as i64);
        }
        return format!("{value}");
    }
    // JS exponent form: mantissa with shortest digits, `e+21` / `e-7`.
    let rendered = format!("{value:e}");
    match rendered.split_once('e') {
        Some((mantissa, exp)) => {
            let exp: i32 = exp.parse().unwrap_or(0);
            if exp >= 0 {
                format!("{mantissa}e+{exp}")
            } else {
                format!("{mantissa}e{exp}")
            }
        }
        None => rendered,
    }
}

/// JSON-escape a string the way `JSON.stringify` does, for help's
/// `formatDefault`. Control characters and quotes are escaped; non-ASCII is
/// passed through (JS does not escape it either).
pub fn json_stringify(text: &str) -> String {
    let mut out = String::with_capacity(text.len() + 2);
    out.push('"');
    for ch in text.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            '\x08' => out.push_str("\\b"),
            '\x0c' => out.push_str("\\f"),
            c if (c as u32) < 0x20 => {
                out.push_str(&format!("\\u{:04x}", c as u32));
            }
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

/// Whether a spec carries a deprecation that should be shown.
pub fn is_deprecated(spec: &ArgSpec) -> bool {
    matches!(
        spec.deprecated,
        Some(Deprecated::Flag) | Some(Deprecated::Reason(_))
    )
}
