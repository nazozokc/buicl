//! Walking tokens against the compiled tree.
//!
//! The walk resolves the command path and collects raw option occurrences in
//! one pass, because both depend on each other: whether `--verbose` consumes
//! the next token depends on the command that is in scope at that point, and
//! the command can only be known once its name is seen. Descending as soon as
//! a name matches keeps the scope exact and avoids a second guess.
//!
//! Nothing here coerces values or applies defaults; the walk only says what
//! was typed and where it landed.

use std::error::Error;

use crate::arg::ArgSpec;
use crate::compile::CompiledNode;
use crate::errors::{UnknownCommandError, UnknownOptionError, UsageError};
use crate::suggest::did_you_mean;
use crate::util::{is_switch, is_value_like, kebab};

use super::tokenize::Token;

/// One option as typed, before it becomes a typed value.
#[derive(Clone)]
pub struct Occurrence {
    pub key: String,
    pub spec: ArgSpec,
    /// Stable compiled-entry identity, for the descendant-scope check.
    pub id: u64,
    pub value: OccValue,
}

#[derive(Debug, Clone)]
pub enum OccValue {
    Str(String),
    Bool(bool),
}

/// What the token walk found, before values are resolved.
pub struct WalkResult<'a> {
    /// The node the invocation ended on.
    pub node: &'a CompiledNode,
    pub path: Vec<String>,
    /// Every node visited, root first: deprecation warnings need the ancestors.
    pub trail: Vec<&'a CompiledNode>,
    /// Positional tokens no declared argument has claimed yet.
    pub positionals: Vec<String>,
    /// Everything after `--`.
    pub rest: Vec<String>,
    /// Unknown option tokens accepted by a `passthrough` command.
    pub passthrough: Vec<String>,
    pub occurrences: Vec<Occurrence>,
    /// The command path named by an implicit `help` subcommand, if one was typed.
    pub help_path: Option<Vec<String>>,
}

fn boxed(e: impl Error + Send + Sync + 'static) -> Box<dyn Error + Send + Sync> {
    Box::new(e)
}

fn unknown_long(node: &CompiledNode, typed: &str) -> Box<dyn Error + Send + Sync> {
    let mut candidates: Vec<String> = node.longs.keys().map(|name| format!("--{name}")).collect();
    for entry in &node.args {
        if entry.spec.kind == crate::arg::ArgKind::Boolean && entry.spec.negatable {
            candidates.push(format!("--no-{}", kebab(&entry.key)));
        }
    }
    let refs: Vec<&str> = candidates.iter().map(String::as_str).collect();
    boxed(UnknownOptionError::new(
        typed.to_string(),
        did_you_mean(typed, refs).as_deref(),
        &node.messages,
    ))
}

fn unknown_short(node: &CompiledNode, typed: &str) -> Box<dyn Error + Send + Sync> {
    let candidates: Vec<String> = node.shorts.keys().map(|c| format!("-{c}")).collect();
    let refs: Vec<&str> = candidates.iter().map(String::as_str).collect();
    boxed(UnknownOptionError::new(
        typed.to_string(),
        did_you_mean(typed, refs).as_deref(),
        &node.messages,
    ))
}

fn consume_value(tokens: &[Token], index: usize) -> Option<(String, usize)> {
    let next = tokens.get(index + 1)?;
    // A negative number tokenizes as a short option (`-33.86`), so the token
    // kind cannot decide this: `is_value_like` does, checked against the raw
    // spelling so `--lat -33.86` keeps working.
    let raw = next.raw()?;
    if is_value_like(raw) {
        Some((raw.to_string(), index + 1))
    } else {
        None
    }
}

/// Reject options collected for the command we are leaving.
///
/// Only options the child actually inherits (globals and builtins, shared
/// entries) may cross the boundary; identity is the compiled entry id.
fn assert_options_apply(
    occurrences: &[Occurrence],
    child: &CompiledNode,
) -> Result<(), Box<dyn Error + Send + Sync>> {
    for occurrence in occurrences {
        let applies = child
            .args
            .iter()
            .any(|entry| entry.key == occurrence.key && entry.id == occurrence.id);
        if applies {
            continue;
        }
        return Err(boxed(UsageError::with_hint(
            (child.messages.option_does_not_apply)(
                &format!("--{}", kebab(&occurrence.key)),
                &child.key,
            ),
            (child.messages.option_does_not_apply_hint)(&child.key),
        )));
    }
    Ok(())
}

/// Walk `tokens`, descending through the command tree as names appear.
pub fn walk_tokens<'a>(
    root: &'a CompiledNode,
    tokens: &[Token],
) -> Result<WalkResult<'a>, Box<dyn Error + Send + Sync>> {
    let mut path: Vec<String> = Vec::new();
    let mut trail: Vec<&CompiledNode> = vec![root];
    let mut positionals: Vec<String> = Vec::new();
    let mut rest: Vec<String> = Vec::new();
    let mut passthrough: Vec<String> = Vec::new();
    let mut occurrences: Vec<Occurrence> = Vec::new();
    let default_command = root.default_command.clone();

    let fallback = |root: &'a CompiledNode| -> Option<&'a CompiledNode> {
        let name = default_command.as_ref()?;
        root.child(name)
    };

    let mut node = root;
    let mut literal = false;
    let mut index = 0usize;

    while index < tokens.len() {
        let token = &tokens[index];

        match token {
            Token::Terminator => {
                literal = true;
                index += 1;
                continue;
            }
            Token::Positional { raw } => {
                if literal {
                    rest.push(raw.clone());
                    index += 1;
                    continue;
                }

                if let Some(child) = node.child(raw) {
                    assert_options_apply(&occurrences, child)?;
                    node = child;
                    path.push(child.key.clone());
                    trail.push(child);
                    index += 1;
                    continue;
                }

                // `help <command>` is a routing shortcut on every group.
                if raw == "help" && !node.children.is_empty() {
                    let mut target: Vec<String> = Vec::new();
                    for remaining in tokens.iter().skip(index + 1) {
                        if matches!(remaining, Token::Terminator)
                            || remaining.raw().is_some_and(|r| r.starts_with('-'))
                        {
                            break;
                        }
                        if let Token::Positional { raw: r } = remaining {
                            target.push(r.clone());
                        }
                    }
                    let mut help_path = path.clone();
                    help_path.extend(target);
                    return Ok(WalkResult {
                        node,
                        path,
                        trail,
                        positionals,
                        rest,
                        passthrough,
                        occurrences,
                        help_path: Some(help_path),
                    });
                }

                if !node.children.is_empty() {
                    if std::ptr::eq(node, root) {
                        if let Some(fb) = fallback(root) {
                            assert_options_apply(&occurrences, fb)?;
                            node = fb;
                            path.push(fb.key.clone());
                            trail.push(fb);
                            continue;
                        }
                    }
                    let candidates: Vec<&str> = node.children.keys().map(String::as_str).collect();
                    return Err(boxed(UnknownCommandError::new(
                        raw.clone(),
                        did_you_mean(raw, candidates).as_deref(),
                        &node.messages,
                    )));
                }

                positionals.push(raw.clone());
                index += 1;
                continue;
            }
            Token::Long { raw, name, value } => {
                let mut entry = node.long_entry(name).map(|e| e.cloned());
                let mut negated = false;

                if entry.is_none() && name.starts_with("no-") {
                    if let Some(base) = node.long_entry(&name[3..]) {
                        if base.spec.kind == crate::arg::ArgKind::Boolean && base.spec.negatable {
                            entry = Some(base.cloned());
                            negated = true;
                        }
                    }
                }

                let Some(entry) = entry else {
                    if std::ptr::eq(node, root) {
                        if let Some(fb) = fallback(root) {
                            assert_options_apply(&occurrences, fb)?;
                            node = fb;
                            path.push(fb.key.clone());
                            trail.push(fb);
                            continue;
                        }
                    }
                    if node.passthrough {
                        passthrough.push(raw.clone());
                        index += 1;
                        continue;
                    }
                    return Err(unknown_long(node, &format!("--{name}")));
                };

                if negated {
                    if value.is_some() {
                        return Err(boxed(UsageError::new((node
                            .messages
                            .option_takes_no_value)(
                            &format!("--{name}")
                        ))));
                    }
                    occurrences.push(Occurrence {
                        key: entry.key.clone(),
                        spec: entry.spec.clone(),
                        id: entry.id,
                        value: OccValue::Bool(false),
                    });
                    index += 1;
                    continue;
                }

                if is_switch(&entry.spec) {
                    if value.is_some() {
                        return Err(boxed(UsageError::new((node
                            .messages
                            .option_takes_no_value)(
                            &format!("--{name}")
                        ))));
                    }
                    occurrences.push(Occurrence {
                        key: entry.key.clone(),
                        spec: entry.spec.clone(),
                        id: entry.id,
                        value: OccValue::Bool(true),
                    });
                    index += 1;
                    continue;
                }

                let mut opt_value = value.clone();
                if opt_value.is_none() {
                    if let Some((consumed, next_index)) = consume_value(tokens, index) {
                        opt_value = Some(consumed);
                        index = next_index;
                    }
                }
                let Some(value_str) = opt_value else {
                    return Err(boxed(UsageError::new((node.messages.option_needs_value)(
                        &format!("--{name}"),
                    ))));
                };

                occurrences.push(Occurrence {
                    key: entry.key.clone(),
                    spec: entry.spec.clone(),
                    id: entry.id,
                    value: OccValue::Str(value_str),
                });
                index += 1;
                continue;
            }
            Token::Short { raw, chars, value } => {
                let chars_vec: Vec<char> = chars.chars().collect();
                let first = chars_vec.first().copied().unwrap_or('\0');

                if node.short_entry(first).is_none() {
                    // Not a known flag: `-33.86` is a latitude, not an option.
                    if value.is_none() && is_value_like(raw) {
                        if literal {
                            rest.push(raw.clone());
                        } else {
                            positionals.push(raw.clone());
                        }
                        index += 1;
                        continue;
                    }
                    if std::ptr::eq(node, root) {
                        if let Some(fb) = fallback(root) {
                            assert_options_apply(&occurrences, fb)?;
                            node = fb;
                            path.push(fb.key.clone());
                            trail.push(fb);
                            continue;
                        }
                    }
                    if node.passthrough {
                        passthrough.push(raw.clone());
                        index += 1;
                        continue;
                    }
                    return Err(unknown_short(node, &format!("-{first}")));
                }

                // A passthrough command keeps an unknown bundle whole: drop any
                // boolean occurrence already collected from it and restore a
                // consumed value token.
                let occurrence_mark = occurrences.len();
                let index_mark = index;
                let mut retry = false;

                let mut offset = 0usize;
                while offset < chars_vec.len() {
                    let character = chars_vec[offset];
                    let Some(entry) = node.short_entry(character).map(|e| e.cloned()) else {
                        if std::ptr::eq(node, root) {
                            if let Some(fb) = fallback(root) {
                                occurrences.truncate(occurrence_mark);
                                index = index_mark;
                                assert_options_apply(&occurrences, fb)?;
                                node = fb;
                                path.push(fb.key.clone());
                                trail.push(fb);
                                retry = true;
                                break;
                            }
                        }
                        if node.passthrough {
                            occurrences.truncate(occurrence_mark);
                            index = index_mark;
                            passthrough.push(raw.clone());
                            break;
                        }
                        return Err(unknown_short(node, &format!("-{character}")));
                    };

                    if is_switch(&entry.spec) {
                        let is_last = offset == chars_vec.len() - 1;
                        if is_last && value.is_some() {
                            return Err(boxed(UsageError::new((node
                                .messages
                                .option_takes_no_value)(
                                &format!("-{character}")
                            ))));
                        }
                        occurrences.push(Occurrence {
                            key: entry.key.clone(),
                            spec: entry.spec.clone(),
                            id: entry.id,
                            value: OccValue::Bool(true),
                        });
                        offset += 1;
                        continue;
                    }

                    let remainder: String = chars_vec[offset + 1..].iter().collect();
                    let mut opt_value = value.clone();
                    if opt_value.is_none() {
                        if !remainder.is_empty() {
                            opt_value = Some(remainder);
                        } else if let Some((consumed, next_index)) = consume_value(tokens, index) {
                            opt_value = Some(consumed);
                            index = next_index;
                        }
                    }
                    let Some(value_str) = opt_value else {
                        return Err(boxed(UsageError::new((node.messages.option_needs_value)(
                            &format!("-{character}"),
                        ))));
                    };

                    occurrences.push(Occurrence {
                        key: entry.key.clone(),
                        spec: entry.spec.clone(),
                        id: entry.id,
                        value: OccValue::Str(value_str),
                    });
                    break;
                }
                if retry {
                    continue;
                }
                index += 1;
            }
        }
    }

    // A bare invocation dispatches to the default command unless help/version
    // was asked or the root runs.
    let asked_builtin = occurrences
        .iter()
        .any(|o| o.key == "help" || o.key == "version");
    if std::ptr::eq(node, root) && default_command.is_some() && node.run.is_none() && !asked_builtin
    {
        if let Some(fb) = root.child(default_command.as_deref().unwrap_or("")) {
            assert_options_apply(&occurrences, fb)?;
            node = fb;
            path.push(fb.key.clone());
            trail.push(fb);
        }
    }

    Ok(WalkResult {
        node,
        path,
        trail,
        positionals,
        rest,
        passthrough,
        occurrences,
        help_path: None,
    })
}
