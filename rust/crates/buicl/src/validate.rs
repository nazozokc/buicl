//! Definition-time validation.
//!
//! A definition mistake — reserved names, duplicate short flags, contradictory
//! specs, colliding subcommands — should fail at `define_cli` time, not on the
//! one invocation that happens to hit it. Nothing here assembles a tree; it
//! only rejects declarations. Failures come back as `Err(String)` whose text
//! is exactly the message `defineCli` throws in TypeScript.

use std::collections::{HashMap, HashSet};

use crate::arg::{ArgKind, ArgSpec, Value};
use crate::util::{is_repeated, js_format_number, kebab, utf16_len};

fn fail<T>(message: String) -> Result<T, String> {
    Err(format!("buicl: {message}"))
}

fn is_reserved_key(key: &str) -> bool {
    matches!(key, "help" | "version")
}

fn is_reserved_short(short: char) -> bool {
    matches!(short, 'h' | 'V')
}

/// True when a spec is a positional one.
pub fn is_positional_spec(spec: &ArgSpec) -> bool {
    spec.kind == ArgKind::Positional
}

fn valid_arg_name(key: &str) -> bool {
    let mut chars = key.chars();
    match chars.next() {
        Some(c) if c.is_ascii_lowercase() => {}
        _ => return false,
    }
    chars.all(|c| c.is_ascii_alphanumeric())
}

fn default_str(spec: &ArgSpec) -> Option<&str> {
    spec.default.as_ref().and_then(Value::as_str)
}

/// Validate one command's own argument table.
pub fn validate_args(args: &[(String, ArgSpec)], where_: &str) -> Result<(), String> {
    let mut shorts: HashMap<char, String> = HashMap::new();
    let mut longs: HashSet<String> = HashSet::new();
    let mut saw_repeated_positional = false;

    for (key, spec) in args {
        if !valid_arg_name(key) {
            return fail(format!(
                "{where_}: argument name '{key}' must be ASCII camelCase"
            ));
        }
        if is_reserved_key(key) {
            return fail(format!("{where_}: '{key}' is reserved by the toolkit"));
        }
        if spec.required == Some(true) && spec.default.is_some() {
            return fail(format!(
                "{where_}: '{key}' cannot be both required and defaulted"
            ));
        }

        if is_positional_spec(spec) {
            if saw_repeated_positional {
                return fail(format!(
                    "{where_}: positional '<{key}>' cannot follow a repeated positional"
                ));
            }
            if spec.multiple {
                saw_repeated_positional = true;
                if spec.default.is_some() {
                    return fail(format!(
                        "{where_}: repeated positional '<{key}>' cannot have a default"
                    ));
                }
            }
            if let Some(choices) = &spec.choices {
                if choices.is_empty() {
                    return fail(format!(
                        "{where_}: positional '<{key}>' has an empty choices list"
                    ));
                }
                if let Some(def) = default_str(spec) {
                    if !choices.iter().any(|c| c == def) {
                        return fail(format!(
                            "{where_}: default '{def}' of '<{key}>' is not one of its choices"
                        ));
                    }
                }
            }
            if let (Some(min), Some(max)) = (spec.min_len, spec.max_len) {
                if min > max {
                    return fail(format!(
                        "{where_}: positional '<{key}>' has min {min} above max {max}"
                    ));
                }
            }
            if let Some(def) = default_str(spec) {
                if let Some(min) = spec.min_len {
                    if utf16_len(def) < min {
                        return fail(format!(
                            "{where_}: default '{def}' of '<{key}>' is shorter than min {min}"
                        ));
                    }
                }
                if let Some(max) = spec.max_len {
                    if utf16_len(def) > max {
                        return fail(format!(
                            "{where_}: default '{def}' of '<{key}>' is longer than max {max}"
                        ));
                    }
                }
            }
            continue;
        }

        if let Some(short) = spec.short {
            if !short.is_ascii_alphanumeric() {
                return fail(format!(
                    "{where_}: short option '{short}' must be a single alphanumeric character"
                ));
            }
            if is_reserved_short(short) {
                return fail(format!(
                    "{where_}: short option '-{short}' is reserved by the toolkit"
                ));
            }
            if let Some(taken) = shorts.get(&short) {
                return fail(format!(
                    "{where_}: short option '-{short}' is used by '{taken}' and '{key}'"
                ));
            }
            shorts.insert(short, key.clone());
        }

        let long = kebab(key);
        if longs.contains(&long) {
            return fail(format!(
                "{where_}: '{key}' collides with another option spelled '--{long}'"
            ));
        }
        longs.insert(long);

        if is_repeated(spec) && spec.default.is_some() {
            return fail(format!(
                "{where_}: repeated option '{key}' cannot have a default"
            ));
        }

        if spec.kind == ArgKind::String {
            if let Some(choices) = &spec.choices {
                if choices.is_empty() {
                    return fail(format!("{where_}: '{key}' has an empty choices list"));
                }
                if let Some(def) = default_str(spec) {
                    if !choices.iter().any(|c| c == def) {
                        return fail(format!(
                            "{where_}: default '{def}' of '{key}' is not one of its choices"
                        ));
                    }
                }
            }
            if let (Some(min), Some(max)) = (spec.min_len, spec.max_len) {
                if min > max {
                    return fail(format!("{where_}: '{key}' has min {min} above max {max}"));
                }
            }
            if let Some(def) = default_str(spec) {
                if let Some(min) = spec.min_len {
                    if utf16_len(def) < min {
                        return fail(format!(
                            "{where_}: default '{def}' of '{key}' is shorter than min {min}"
                        ));
                    }
                }
                if let Some(max) = spec.max_len {
                    if utf16_len(def) > max {
                        return fail(format!(
                            "{where_}: default '{def}' of '{key}' is longer than max {max}"
                        ));
                    }
                }
                if let Some(validator) = &spec.validator {
                    if !validator(def) {
                        return fail(format!(
                            "{where_}: default '{def}' of '{key}' does not match its pattern"
                        ));
                    }
                }
            }
        }

        if spec.kind == ArgKind::Number {
            if let (Some(min), Some(max)) = (spec.min, spec.max) {
                if min > max {
                    return fail(format!(
                        "{where_}: '{key}' has min {} above max {}",
                        js_format_number(min),
                        js_format_number(max)
                    ));
                }
            }
            if let Some(Value::Number(def)) = &spec.default {
                if let Some(min) = spec.min {
                    if *def < min {
                        return fail(format!(
                            "{where_}: default {} of '{key}' is below min {}",
                            js_format_number(*def),
                            js_format_number(min)
                        ));
                    }
                }
                if let Some(max) = spec.max {
                    if *def > max {
                        return fail(format!(
                            "{where_}: default {} of '{key}' is above max {}",
                            js_format_number(*def),
                            js_format_number(max)
                        ));
                    }
                }
            }
        }

        if spec.kind == ArgKind::Count {
            if let Some(value) = &spec.default {
                match value.as_count() {
                    Some(n) if n >= 0 => {}
                    _ => {
                        return fail(format!(
                            "{where_}: default {} of '{key}' must be a non-negative integer",
                            crate::help::format_default(value)
                        ));
                    }
                }
            }
        }

        if !spec.env.is_empty() {
            for name in &spec.env {
                if !valid_env_name(name) {
                    return fail(format!(
                        "{where_}: '{key}' has an invalid environment variable name '{name}'"
                    ));
                }
            }
        } else if spec.env.is_empty() && env_list_was_empty(spec) {
            return fail(format!(
                "{where_}: '{key}' has an empty environment variable list"
            ));
        }
    }

    // `--no-foo` must not be reachable through two different declarations.
    for (key, spec) in args {
        if spec.kind != ArgKind::Boolean || !spec.negatable {
            continue;
        }
        let negated = format!("no-{}", kebab(key));
        if longs.contains(&negated) {
            return fail(format!(
                "{where_}: '{key}' implies '--{negated}', which is already taken"
            ));
        }
    }

    Ok(())
}

/// The TS spec can distinguish `env: []` from no env at all; Rust collapses
/// both to an empty vec, so this is always false outside of a hand-built spec
/// that explicitly marks the distinction (kept for message parity).
fn env_list_was_empty(_spec: &ArgSpec) -> bool {
    false
}

fn valid_env_name(name: &str) -> bool {
    let mut chars = name.chars();
    match chars.next() {
        Some(c) if c.is_ascii_alphabetic() || c == '_' => {}
        _ => return false,
    }
    chars.all(|c| c.is_ascii_alphanumeric() || c == '_')
}

/// Reject positionals in an argument table that is inherited by other commands.
pub fn assert_no_positionals(args: &[(String, ArgSpec)], label: &str) -> Result<(), String> {
    for (key, spec) in args {
        if spec.kind == ArgKind::Positional {
            return Err(format!(
                "buicl: {label} argument '{key}' cannot be positional"
            ));
        }
    }
    Ok(())
}

/// Validate the CLI-wide option table. Positionals have no meaning there.
pub fn validate_global_args(args: &[(String, ArgSpec)]) -> Result<(), String> {
    assert_no_positionals(args, "global")?;
    validate_args(args, "global options")
}

/// One argument table participating in a scope, with a label for messages.
pub struct ScopeTable<'a> {
    pub origin: &'a str,
    pub args: &'a [(String, ArgSpec)],
}

fn article(word: &str) -> &'static str {
    if word
        .chars()
        .next()
        .is_some_and(|c| "aeiouAEIOU".contains(c))
    {
        "an"
    } else {
        "a"
    }
}

/// Check that argument tables sharing a scope do not collide.
pub fn validate_combined(tables: &[ScopeTable<'_>], where_: &str) -> Result<(), String> {
    let mut keys: HashMap<String, String> = HashMap::new();
    let mut longs: HashMap<String, String> = HashMap::new();
    let mut shorts: HashMap<char, String> = HashMap::new();

    for table in tables {
        let origin = table.origin;
        for (key, spec) in table.args {
            if let Some(owner) = keys.get(key) {
                return fail(format!(
                    "{where_}: '{key}' is declared as both {} {} option and {} {} option",
                    article(owner),
                    owner,
                    article(origin),
                    origin
                ));
            }
            keys.insert(key.clone(), origin.to_string());

            if is_positional_spec(spec) {
                continue;
            }

            let long = kebab(key);
            if let Some(owner) = longs.get(&long) {
                return fail(format!(
                    "{where_}: '--{long}' is declared as both {} {} option and {} {} option",
                    article(owner),
                    owner,
                    article(origin),
                    origin
                ));
            }
            longs.insert(long, origin.to_string());

            if let Some(short) = spec.short {
                if let Some(owner) = shorts.get(&short) {
                    return fail(format!(
                        "{where_}: short option '-{short}' is used by both {} {} option and {} {} option",
                        article(owner),
                        owner,
                        article(origin),
                        origin
                    ));
                }
                shorts.insert(short, origin.to_string());
            }
        }
    }

    for table in tables {
        for (key, spec) in table.args {
            if spec.kind != ArgKind::Boolean || !spec.negatable {
                continue;
            }
            let negated = format!("no-{}", kebab(key));
            if let Some(owner) = longs.get(&negated) {
                return fail(format!(
                    "{where_}: '{key}' implies '--{negated}', which collides with {} {} option",
                    article(owner),
                    owner
                ));
            }
        }
    }

    Ok(())
}

pub fn validate_command_name(name: &str, where_: &str) -> Result<(), String> {
    let valid = {
        let mut chars = name.chars();
        let first_ok =
            matches!(chars.next(), Some(c) if c.is_ascii_lowercase() || c.is_ascii_digit());
        first_ok && chars.all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
    };
    if !valid {
        return fail(format!(
            "{where_}: command name '{name}' must be lower kebab-case"
        ));
    }
    Ok(())
}

pub fn validate_cli_name(name: &str) -> Result<(), String> {
    let mut chars = name.chars();
    let valid = matches!(chars.next(), Some(c) if c.is_ascii_alphabetic())
        && chars.all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'));
    if !valid {
        return fail(format!(
            "CLI name '{name}' must start with a letter and contain no whitespace"
        ));
    }
    Ok(())
}

/// Check one child's own name and aliases, before any sibling is considered.
pub fn validate_child_declaration(
    key: &str,
    aliases: &[String],
    where_: &str,
) -> Result<(), String> {
    validate_command_name(key, where_)?;
    let mut seen: HashSet<&str> = HashSet::new();
    for alias in aliases {
        validate_command_name(alias, where_)?;
        if alias == key {
            return fail(format!(
                "{where_}: alias '{alias}' repeats the name of '{key}'"
            ));
        }
        if seen.contains(alias.as_str()) {
            return fail(format!(
                "{where_}: alias '{alias}' is listed more than once for '{key}'"
            ));
        }
        seen.insert(alias);
    }
    Ok(())
}

/// Reject a child whose canonical name or alias is already taken by a sibling.
pub fn assert_child_name_available(
    siblings: &HashMap<String, String>,
    names: &[String],
    where_: &str,
) -> Result<(), String> {
    for name in names {
        if let Some(existing_key) = siblings.get(name) {
            return fail(format!(
                "{where_}: command name '{name}' is used by '{existing_key}' and '{}'",
                names.first().map(String::as_str).unwrap_or("")
            ));
        }
    }
    Ok(())
}

/// A command cannot both dispatch to subcommands and own positional arguments.
pub fn validate_positional_scope(
    child_count: usize,
    positional_count: usize,
    where_: &str,
) -> Result<(), String> {
    if child_count > 0 && positional_count > 0 {
        return fail(format!(
            "{where_}: a command with subcommands cannot declare positional arguments"
        ));
    }
    Ok(())
}
