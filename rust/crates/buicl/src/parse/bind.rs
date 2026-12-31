//! Binding resolved values to the declared arguments.
//!
//! By the time this runs every typed value exists; binding applies the
//! environment fallback, defaults, enforces required options and distributes
//! positional tokens across declared positional arguments. `--help` and
//! `--version` skip the checks: asking for the manual is not an invocation to
//! validate.

use std::collections::HashMap;
use std::error::Error;

use crate::arg::{ArgKind, ArgSpec, Value, Values};
use crate::compile::CompiledNode;
use crate::errors::{InvalidValueError, UsageError};
use crate::messages::Messages;
use crate::util::{env_names, is_repeated, js_number, js_trim, kebab, utf16_len};

use super::coerce::coerce_value;
use super::walk::OccValue;

/// How many values a positional needs at minimum.
fn minimum_count(spec: &ArgSpec) -> usize {
    if spec.multiple {
        if spec.required == Some(true) {
            1
        } else {
            0
        }
    } else if spec.required == Some(false) || spec.default.is_some() {
        0
    } else {
        1
    }
}

/// Parse the truthy/falsy spellings accepted for a boolean environment value.
fn boolean_from_env(raw: &str) -> Option<bool> {
    match js_trim(raw).to_lowercase().as_str() {
        "1" | "true" | "yes" | "on" => Some(true),
        "0" | "false" | "no" | "off" => Some(false),
        _ => None,
    }
}

/// Read the first environment variable an option declares.
///
/// The value is coerced exactly like a CLI token, so `PORT=nope` fails the
/// same way `--port nope` does (with the failure wrapped in `envInvalid`).
fn read_env(
    key: &str,
    spec: &ArgSpec,
    env: &HashMap<String, String>,
    messages: &Messages,
) -> Result<Option<Value>, InvalidValueError> {
    for name in env_names(spec) {
        let Some(raw) = env.get(name) else { continue };

        let attempt = |raw: &str| -> Result<Value, InvalidValueError> {
            match spec.kind {
                ArgKind::Boolean => match boolean_from_env(raw) {
                    Some(parsed) => Ok(Value::Bool(parsed)),
                    None => Err(InvalidValueError::new(format!(
                        "expected a boolean, got '{raw}'"
                    ))),
                },
                ArgKind::Count => {
                    let parsed = js_number(raw);
                    if parsed.fract() != 0.0 || parsed < 0.0 || !parsed.is_finite() {
                        Err(InvalidValueError::new(format!(
                            "expected a non-negative integer, got '{raw}'"
                        )))
                    } else {
                        Ok(Value::Count(parsed as i64))
                    }
                }
                _ => {
                    let coerced =
                        coerce_value(key, spec, &OccValue::Str(raw.to_string()), messages)?;
                    Ok(if is_repeated(spec) {
                        Value::List(vec![coerced])
                    } else {
                        coerced
                    })
                }
            }
        };

        return attempt(raw).map(Some).map_err(|e| {
            InvalidValueError::new((messages.env_invalid)(
                name,
                &format!("--{}", kebab(key)),
                e.message(),
            ))
        });
    }
    Ok(None)
}

/// Check one positional token against its choices and length limits.
fn validate_positional_value(
    key: &str,
    spec: &ArgSpec,
    value: &str,
    messages: &Messages,
) -> Result<String, InvalidValueError> {
    let subject = format!("argument '<{key}>'");
    if let Some(choices) = &spec.choices {
        if !choices.iter().any(|c| c == value) {
            return Err(InvalidValueError::new(
                messages.invalid_choice_text(&subject, choices, value),
            ));
        }
    }
    if let Some(min) = spec.min_len {
        if utf16_len(value) < min {
            return Err(InvalidValueError::new((messages.too_short)(
                &subject, min as f64,
            )));
        }
    }
    if let Some(max) = spec.max_len {
        if utf16_len(value) > max {
            return Err(InvalidValueError::new((messages.too_long)(
                &subject, max as f64,
            )));
        }
    }
    Ok(value.to_string())
}

/// Validate an assigned positional, including every element of a repeated one.
fn validate_positional(
    key: &str,
    spec: &ArgSpec,
    value: Option<&Value>,
    messages: &Messages,
) -> Result<(), InvalidValueError> {
    let Some(value) = value else { return Ok(()) };
    match value {
        Value::List(items) => {
            for item in items {
                validate_positional_value(key, spec, &value_string(item), messages)?;
            }
            Ok(())
        }
        other => {
            validate_positional_value(key, spec, &value_string(other), messages)?;
            Ok(())
        }
    }
}

fn value_string(value: &Value) -> String {
    match value {
        Value::String(s) => s.clone(),
        Value::Number(n) => crate::util::js_format_number(*n),
        Value::Bool(b) => b.to_string(),
        Value::Count(n) => n.to_string(),
        Value::List(_) => String::new(),
        Value::Custom(_) => String::new(),
    }
}

/// The final value table plus the positional tokens left unclaimed.
pub struct BoundArguments {
    pub values: Values,
    /// Positional tokens no declared argument claimed.
    pub positionals: Vec<String>,
}

/// Apply the environment fallback, defaults and positional assignment to
/// already-resolved values.
pub fn bind_arguments(
    node: &CompiledNode,
    mut values: Values,
    positionals: &[String],
    skip_validation: bool,
    env: &HashMap<String, String>,
) -> Result<BoundArguments, Box<dyn Error + Send + Sync>> {
    values.remove("help");
    values.remove("version");

    if skip_validation {
        return Ok(BoundArguments {
            values,
            positionals: positionals.to_vec(),
        });
    }

    let messages = &node.messages;

    for entry in &node.args {
        let (key, spec) = (&entry.key, &entry.spec);
        if spec.kind == ArgKind::Positional || values.has(key) {
            continue;
        }

        if let Some(from_env) = read_env(key, spec, env, messages)
            .map_err(|e| Box::new(e) as Box<dyn Error + Send + Sync>)?
        {
            values.insert(key, from_env);
            continue;
        }

        if spec.kind == ArgKind::Count {
            let default = spec.default.as_ref().and_then(Value::as_count).unwrap_or(0);
            values.insert(key, Value::Count(default));
            continue;
        }

        if let Some(default) = &spec.default {
            values.insert(key, default.clone());
            continue;
        }

        if spec.required == Some(true) {
            let label = match spec.short {
                Some(short) => format!("-{short}, --{}", kebab(key)),
                None => format!("--{}", kebab(key)),
            };
            return Err(Box::new(UsageError::new((messages.missing_option)(&label))));
        }
    }

    // Work out, from the tail, how many tokens later positionals still need
    // so a repeated positional cannot swallow one that is required.
    let mut required_after: HashMap<String, usize> = HashMap::new();
    let mut remaining = 0usize;
    for &idx in node.positionals.iter().rev() {
        let entry = &node.args[idx];
        required_after.insert(entry.key.clone(), remaining);
        remaining += minimum_count(&entry.spec);
    }

    let mut cursor = 0usize;
    for &idx in &node.positionals {
        let entry = &node.args[idx];
        let (key, spec) = (&entry.key, &entry.spec);
        let available = positionals.len().saturating_sub(cursor);
        let after = required_after.get(key).copied().unwrap_or(0);

        if spec.multiple {
            let take = available.saturating_sub(after);
            if take == 0 && spec.required == Some(true) {
                return Err(Box::new(UsageError::new((messages.missing_argument)(
                    &format!("<{key}>..."),
                ))));
            }
            let mut items = Vec::new();
            for item in &positionals[cursor..cursor + take] {
                items.push(Value::String(
                    validate_positional_value(key, spec, item, messages)
                        .map_err(|e| Box::new(e) as Box<dyn Error + Send + Sync>)?,
                ));
            }
            values.insert(key, Value::List(items));
            cursor += take;
            continue;
        }

        if available > after || (minimum_count(spec) == 1 && available > 0) {
            let item = &positionals[cursor];
            let checked = validate_positional_value(key, spec, item, messages)
                .map_err(|e| Box::new(e) as Box<dyn Error + Send + Sync>)?;
            values.insert(key, Value::String(checked));
            cursor += 1;
            continue;
        }

        if let Some(default) = &spec.default {
            values.insert(key, default.clone());
            continue;
        }

        if minimum_count(spec) == 1 {
            return Err(Box::new(UsageError::new((messages.missing_argument)(
                &format!("<{key}>"),
            ))));
        }
    }

    // Defaults bypassed the token path above, so check them too.
    for &idx in &node.positionals {
        let entry = &node.args[idx];
        validate_positional(&entry.key, &entry.spec, values.get(&entry.key), messages)
            .map_err(|e| Box::new(e) as Box<dyn Error + Send + Sync>)?;
    }

    Ok(BoundArguments {
        values,
        positionals: positionals[cursor..].to_vec(),
    })
}
