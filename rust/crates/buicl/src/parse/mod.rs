//! Parsing `argv` against the compiled tree.
//!
//! The submodules compose the pipeline: `tokenize` splits argv into tokens,
//! `walk` resolves the command path and collects raw occurrences, `coerce`
//! turns occurrences into typed values, and `bind` applies defaults and
//! positional assignment. What `argv` intends (`--help`, `--version`) is
//! decided in `intent` (here) before any of that validation runs.

pub mod bind;
pub mod coerce;
pub mod walk;

use std::collections::{HashMap, HashSet};
use std::error::Error;

use crate::arg::Values;
use crate::compile::CompiledNode;
use crate::util::kebab;

use bind::bind_arguments;
use coerce::resolve_occurrences;
use walk::{walk_tokens, WalkResult};

/// One lexical unit of the command line.
pub mod tokenize {
    /// A token produced by [`tokenize`].
    #[derive(Debug, Clone)]
    pub enum Token {
        Long {
            raw: String,
            name: String,
            value: Option<String>,
        },
        Short {
            raw: String,
            chars: String,
            value: Option<String>,
        },
        Positional {
            raw: String,
        },
        Terminator,
    }

    impl Token {
        pub fn raw(&self) -> Option<&str> {
            match self {
                Token::Long { raw, .. } | Token::Short { raw, .. } | Token::Positional { raw } => {
                    Some(raw)
                }
                Token::Terminator => None,
            }
        }
    }

    /// Split `argv` into tokens.
    ///
    /// - `--` ends option parsing; everything after it stays literal
    /// - `--name` / `--name=value`
    /// - `-x` / `-x=value` / `-abc` / `-n5` (unpacked later)
    /// - `-` alone is a positional, as is anything not flag-shaped
    pub fn tokenize(argv: &[String]) -> Vec<Token> {
        let mut tokens = Vec::new();
        let mut terminated = false;

        for raw in argv {
            if terminated {
                tokens.push(Token::Positional { raw: raw.clone() });
                continue;
            }

            if raw == "--" {
                tokens.push(Token::Terminator);
                terminated = true;
                continue;
            }

            if let Some(rest) = raw.strip_prefix("--") {
                match rest.find('=') {
                    None => {
                        if rest.is_empty() {
                            tokens.push(Token::Positional { raw: raw.clone() });
                        } else {
                            tokens.push(Token::Long {
                                raw: raw.clone(),
                                name: rest.to_string(),
                                value: None,
                            });
                        }
                    }
                    Some(sep) => {
                        let name = &rest[..sep];
                        if name.is_empty() {
                            tokens.push(Token::Positional { raw: raw.clone() });
                        } else {
                            tokens.push(Token::Long {
                                raw: raw.clone(),
                                name: name.to_string(),
                                value: Some(rest[sep + 1..].to_string()),
                            });
                        }
                    }
                }
                continue;
            }

            if raw.len() > 1 && raw.starts_with('-') {
                let body = &raw[1..];
                match body.find('=') {
                    None => tokens.push(Token::Short {
                        raw: raw.clone(),
                        chars: body.to_string(),
                        value: None,
                    }),
                    Some(sep) => tokens.push(Token::Short {
                        raw: raw.clone(),
                        chars: body[..sep].to_string(),
                        value: Some(body[sep + 1..].to_string()),
                    }),
                }
                continue;
            }

            tokens.push(Token::Positional { raw: raw.clone() });
        }

        tokens
    }
}

pub use tokenize::{tokenize, Token};

/// Whether `argv` asked for the manual, ignoring whether the rest of it
/// makes sense.
pub fn requests_help(tokens: &[Token]) -> bool {
    tokens.iter().any(|token| match token {
        Token::Long { name, value, .. } => name == "help" && value.is_none(),
        Token::Short { chars, value, .. } => chars == "h" && value.is_none(),
        _ => false,
    })
}

/// Whether `argv` asked for the version, ignoring the rest of it.
pub fn requests_version(tokens: &[Token]) -> bool {
    tokens.iter().any(|token| match token {
        Token::Long { name, value, .. } => name == "version" && value.is_none(),
        Token::Short { chars, value, .. } => chars == "V" && value.is_none(),
        _ => false,
    })
}

/// Find the deepest command the tokens name, without validating options.
///
/// Used only when a help request has to survive a malformed invocation.
pub fn resolve_path(root: &CompiledNode, tokens: &[Token]) -> Vec<String> {
    let mut path = Vec::new();
    let mut node = root;
    for token in tokens {
        if matches!(token, Token::Terminator) {
            break;
        }
        let Token::Positional { raw } = token else {
            continue;
        };
        match node.child(raw) {
            Some(child) => {
                path.push(child.key.clone());
                node = child;
            }
            None => break,
        }
    }
    path
}

/// The outcome of one successful parse.
pub struct ParseResult<'a> {
    pub node: &'a CompiledNode,
    pub path: Vec<String>,
    pub values: Values,
    /// Positional tokens no declared argument claimed.
    pub positionals: Vec<String>,
    /// Everything after `--`.
    pub rest: Vec<String>,
    /// Unknown option tokens accepted by a `passthrough` command.
    pub passthrough: Vec<String>,
    pub help: bool,
    pub version: bool,
    /// Command path named by an implicit `help` subcommand, when one was typed.
    pub help_path: Option<Vec<String>>,
    /// Warnings about deprecated options and commands that were used.
    pub deprecations: Vec<String>,
}

/// Collect one warning per deprecated option or command that was actually used.
fn deprecation_warnings(walked: &WalkResult<'_>) -> Vec<String> {
    let mut warnings = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();

    let messages = &walked.node.messages;
    for occurrence in &walked.occurrences {
        let Some(deprecated) = &occurrence.spec.deprecated else {
            continue;
        };
        if seen.contains(&occurrence.key) {
            continue;
        }
        seen.insert(occurrence.key.clone());
        warnings.push((messages.deprecated_option)(
            &format!("--{}", kebab(&occurrence.key)),
            deprecated.reason(),
        ));
    }

    // Every command on the way in can be deprecated, not only the one that ran.
    let mut seen_commands: HashSet<String> = HashSet::new();
    for node in &walked.trail {
        let Some(deprecated) = &node.deprecated else {
            continue;
        };
        if seen_commands.contains(&node.key) {
            continue;
        }
        seen_commands.insert(node.key.clone());
        let name = node.names.first().unwrap_or(&node.key);
        warnings.push((messages.deprecated_command)(name, deprecated.reason()));
    }

    warnings
}

/// Parse `argv` against a compiled tree.
///
/// Errors are the boxed concrete error types (`UsageError`,
/// `UnknownOptionError`, `UnknownCommandError`, `InvalidValueError`), so
/// callers can downcast.
pub fn parse_argv<'a>(
    root: &'a CompiledNode,
    argv: &[String],
    env: &HashMap<String, String>,
) -> Result<ParseResult<'a>, Box<dyn Error + Send + Sync>> {
    let tokens = tokenize(argv);
    let wants_help = requests_help(&tokens);
    // A versionless CLI has no `version` builtin at all, so `--version` is an
    // unknown option there rather than a request to rescue.
    let wants_version = root.longs.contains_key("version") && requests_version(&tokens);

    let walked = match walk_tokens(root, &tokens) {
        Ok(walked) => walked,
        Err(error) => {
            if !wants_help && !wants_version {
                return Err(error);
            }
            return Ok(ParseResult {
                node: root,
                path: resolve_path(root, &tokens),
                values: Values::new(),
                positionals: Vec::new(),
                rest: Vec::new(),
                passthrough: Vec::new(),
                help: wants_help,
                version: wants_version,
                help_path: None,
                deprecations: Vec::new(),
            });
        }
    };

    let mut values = match resolve_occurrences(&walked.occurrences, &walked.node.messages) {
        Ok(v) => v,
        Err(error) => {
            if !wants_help && !wants_version {
                return Err(Box::new(error));
            }
            Values::new()
        }
    };

    // `--help` and `--version` must win over a missing argument.
    let help = values.get_bool("help") == Some(true) || walked.help_path.is_some() || wants_help;
    let version = values.get_bool("version") == Some(true) || wants_version;

    let has_help_path = walked.help_path.is_some();
    let node = walked.node;
    let bound = bind_arguments(
        node,
        std::mem::take(&mut values),
        &walked.positionals,
        help || version,
        env,
    )?;

    let _ = has_help_path;
    Ok(ParseResult {
        node,
        path: walked.path.clone(),
        values: bound.values,
        positionals: bound.positionals,
        rest: walked.rest.clone(),
        passthrough: walked.passthrough.clone(),
        help,
        version,
        help_path: walked.help_path.clone(),
        deprecations: if help || version {
            Vec::new()
        } else {
            deprecation_warnings(&walked)
        },
    })
}
