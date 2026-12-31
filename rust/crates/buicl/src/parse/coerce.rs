//! Turning raw occurrences into typed values.
//!
//! This is the only place option values are checked against their specs, so
//! the walk can stay schema-free about values and the binder can assume every
//! value it sees is already the right type.

use crate::arg::{ArgKind, ArgSpec, Value, Values};
use crate::errors::InvalidValueError;
use crate::messages::Messages;
use crate::util::{is_repeated, js_format_number, js_is_blank, js_number, kebab, utf16_len};

use super::walk::{OccValue, Occurrence};

/// Check a string against its choices, length limits and pattern predicate.
///
/// Shared with the environment fallback, so `--out` and `OUT` accept exactly
/// the same values.
pub fn validate_string(
    key: &str,
    spec: &ArgSpec,
    text: &str,
    messages: &Messages,
) -> Result<String, InvalidValueError> {
    let subject = format!("option '--{}'", kebab(key));
    if let Some(choices) = &spec.choices {
        if !choices.iter().any(|c| c == text) {
            return Err(InvalidValueError::new(
                messages.invalid_choice_text(&subject, choices, text),
            ));
        }
    }
    if let Some(min) = spec.min_len {
        if utf16_len(text) < min {
            return Err(InvalidValueError::new((messages.too_short)(
                &subject, min as f64,
            )));
        }
    }
    if let Some(max) = spec.max_len {
        if utf16_len(text) > max {
            return Err(InvalidValueError::new((messages.too_long)(
                &subject, max as f64,
            )));
        }
    }
    if let Some(validator) = &spec.validator {
        if !validator(text) {
            let pattern = spec.pattern_label.as_deref().unwrap_or("");
            return Err(InvalidValueError::new((messages.pattern_mismatch)(
                &subject, pattern, text,
            )));
        }
    }
    Ok(text.to_string())
}

/// Coerce one raw option occurrence.
///
/// Counters are handled by the caller, which accumulates them; booleans only
/// accept `true`/`false`.
pub fn coerce_value(
    key: &str,
    spec: &ArgSpec,
    raw: &OccValue,
    messages: &Messages,
) -> Result<Value, InvalidValueError> {
    match spec.kind {
        ArgKind::Boolean => {
            return Ok(Value::Bool(matches!(raw, OccValue::Bool(true))));
        }
        ArgKind::Count => return Ok(Value::Bool(true)),
        _ => {}
    }

    let text: String = match raw {
        OccValue::Str(s) => s.clone(),
        OccValue::Bool(b) => b.to_string(),
    };
    let subject = format!("option '--{}'", kebab(key));

    if spec.kind == ArgKind::Custom {
        let parse = spec.parse.as_ref().expect("custom spec carries a parse fn");
        return parse(&text).map_err(|detail| {
            InvalidValueError::new((messages.custom_invalid)(&subject, &detail))
        });
    }

    if spec.kind == ArgKind::String {
        return Ok(Value::String(validate_string(key, spec, &text, messages)?));
    }

    // Number. JS treats a whitespace-only string as NaN here even though
    // `Number("")` is 0, so the blank test uses JS whitespace semantics.
    let parsed = if js_is_blank(&text) {
        f64::NAN
    } else {
        js_number(&text)
    };
    if !parsed.is_finite() {
        return Err(InvalidValueError::new((messages.invalid_number)(
            &subject, &text,
        )));
    }
    if let Some(min) = spec.min {
        if parsed < min {
            return Err(InvalidValueError::new((messages.below_min)(&subject, min)));
        }
    }
    if let Some(max) = spec.max {
        if parsed > max {
            return Err(InvalidValueError::new((messages.above_max)(&subject, max)));
        }
    }
    let _ = js_format_number(parsed); // formatting used by messages templates
    Ok(Value::Number(parsed))
}

/// Coerce occurrences into a value table.
///
/// A repeated option collects into a list in the order typed; for a scalar
/// option the last occurrence wins. A counter adds one per occurrence.
pub fn resolve_occurrences(
    occurrences: &[Occurrence],
    messages: &Messages,
) -> Result<Values, InvalidValueError> {
    let mut values = Values::new();

    for occurrence in occurrences {
        let key = &occurrence.key;
        let spec = &occurrence.spec;

        if spec.kind == ArgKind::Count {
            let current = values.get_count(key).unwrap_or(0);
            values.insert(key, Value::Count(current + 1));
            continue;
        }

        let coerced = coerce_value(key, spec, &occurrence.value, messages)?;
        if is_repeated(spec) {
            match values.get_mut(key) {
                Some(Value::List(collected)) => collected.push(coerced),
                _ => {
                    values.insert(key, Value::List(vec![coerced]));
                }
            }
        } else {
            values.insert(key, coerced);
        }
    }

    Ok(values)
}
