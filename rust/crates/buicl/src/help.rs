//! Help rendering: pure string building, no I/O.
//!
//! `Cli::help` exposes the same function, so the text shown by `--help` is the
//! text a document generator or a golden test sees.

use crate::arg::{ArgKind, Value};
use crate::compile::{CompiledCli, CompiledNode};
use crate::describe::{
    has_implicit_help, is_optional_positional, option_entries, visible_children,
};
use crate::errors::UnknownCommandError;
use crate::style::Painter;
use crate::suggest::did_you_mean;
use crate::util::{flag_label, json_stringify, kebab};
use crate::width::{display_width, pad_end, wrap_text};

/// Longest label column before descriptions are pushed out.
const MAX_LABEL_WIDTH: usize = 30;

const BUILTIN_KEYS: [&str; 2] = ["help", "version"];

fn resolve_node<'a>(
    root: &'a CompiledNode,
    path: &[String],
) -> Result<&'a CompiledNode, UnknownCommandError> {
    let mut node = root;
    for name in path {
        match node.child(name) {
            Some(child) => node = child,
            None => {
                let candidates: Vec<&str> = node.children.keys().map(String::as_str).collect();
                let suggestion = did_you_mean(name, candidates);
                return Err(UnknownCommandError::new(
                    name.clone(),
                    suggestion.as_deref(),
                    &node.messages,
                ));
            }
        }
    }
    Ok(node)
}

fn positional_symbol(key: &str, spec: &crate::arg::ArgSpec) -> String {
    let symbol = if spec.multiple {
        format!("<{key}>...")
    } else {
        format!("<{key}>")
    };
    if is_optional_positional(spec) {
        format!("[{symbol}]")
    } else {
        symbol
    }
}

fn render_section(
    title: &str,
    rows: &[(String, String)],
    painter: &Painter,
    width: usize,
) -> Vec<String> {
    if rows.is_empty() {
        return Vec::new();
    }

    let label_width = rows
        .iter()
        .map(|(label, _)| display_width(label))
        .max()
        .unwrap_or(0)
        .min(MAX_LABEL_WIDTH);

    let mut body: Vec<String> = Vec::new();
    for (label, description) in rows {
        if description.is_empty() {
            body.push(format!("  {label}"));
            continue;
        }

        // `pad_end` never truncates, so a label wider than the capped column
        // starts its text further right than `description_column`. Follow the
        // label for this row so wrapped lines stay under their text.
        let column = 2 + label_width.max(display_width(label)) + 2;

        if width.saturating_sub(column) < 10 {
            body.push(format!("  {label}"));
            for line in wrap_text(description, width.saturating_sub(4).max(1)) {
                body.push(format!("    {line}"));
            }
            continue;
        }

        let lines = wrap_text(description, width.saturating_sub(column).max(1));
        let mut iter = lines.into_iter();
        let first = iter.next().unwrap_or_default();
        body.push(format!("  {}  {}", pad_end(label, label_width), first));
        for line in iter {
            body.push(format!("{}{}", " ".repeat(column), line));
        }
    }

    let mut out = vec![String::new(), painter.bold(&format!("{title}:"))];
    out.extend(body);
    out
}

fn option_rows(node: &CompiledNode) -> Vec<(String, String)> {
    let mut rows: Vec<(String, String)> = Vec::new();

    for entry in option_entries(&node.args) {
        if BUILTIN_KEYS.contains(&entry.key.as_str())
            || entry.spec.hidden
            || node.inherited_args.iter().any(|e| e.key == entry.key)
        {
            continue;
        }
        rows.push((
            flag_label(&entry.key, &entry.spec),
            describe_option(&entry.key, &entry.spec),
        ));
    }

    for key in BUILTIN_KEYS {
        if let Some(entry) = node.arg(key) {
            if entry.spec.is_positional() {
                continue;
            }
            rows.push((
                flag_label(key, &entry.spec),
                describe_option(key, &entry.spec),
            ));
        }
    }

    rows
}

/// A default value as one short phrase: strings bare, everything else compact.
pub fn format_default(value: &Value) -> String {
    match value {
        Value::String(s) => {
            let has_control = s
                .chars()
                .any(|c| (c as u32) < 0x20 || (0x7f..=0x9f).contains(&(c as u32)));
            if s.is_empty() || has_control {
                json_stringify(s)
            } else {
                s.clone()
            }
        }
        Value::Number(n) => crate::util::js_format_number(*n),
        Value::Bool(b) => b.to_string(),
        Value::Count(n) => n.to_string(),
        Value::List(values) => values
            .iter()
            .map(format_default)
            .collect::<Vec<_>>()
            .join(", "),
        Value::Custom(_) => "\"<custom>\"".to_string(),
    }
}

/// Description plus every marker help shows inline for an option.
fn describe_option(key: &str, spec: &crate::arg::ArgSpec) -> String {
    let mut parts: Vec<String> = Vec::new();
    if let Some(desc) = &spec.description {
        if !desc.is_empty() {
            parts.push(desc.clone());
        }
    }
    if !spec.env.is_empty() {
        parts.push(format!("[env: {}]", spec.env.join(", ")));
    }
    if spec.kind == ArgKind::String {
        if let Some(choices) = &spec.choices {
            parts.push(format!("[choices: {}]", choices.join(", ")));
        }
    }
    if let Some(default) = &spec.default {
        parts.push(format!("[default: {}]", format_default(default)));
    }
    if spec.required == Some(true) {
        parts.push("(required)".to_string());
    }
    if spec.kind == ArgKind::Boolean && spec.negatable {
        parts.push(format!("[--no-{}]", kebab(key)));
    }
    if spec.deprecated.is_some() {
        parts.push("(deprecated)".to_string());
    }
    parts.join(" ")
}

/// Description plus the alias and deprecation markers for a command listing.
fn describe_command(child: &CompiledNode) -> String {
    let base = child.description.clone().unwrap_or_default();
    let mut notes: Vec<String> = Vec::new();
    if child.names.len() > 1 {
        notes.push(format!("(aliases: {})", child.names[1..].join(", ")));
    }
    if child.deprecated.is_some() {
        notes.push("(deprecated)".to_string());
    }
    if notes.is_empty() {
        base
    } else if base.is_empty() {
        notes.join(" ")
    } else {
        format!("{base} {}", notes.join(" "))
    }
}

/// Render the help for a command path.
///
/// `width` defaults to 80 when `None`.
pub fn render_help(
    cli: &CompiledCli,
    path: &[String],
    painter: &Painter,
    width: Option<usize>,
) -> Result<String, UnknownCommandError> {
    let width = width.unwrap_or(80);
    let node = resolve_node(&cli.root, path)?;
    let mut invocation_parts = vec![cli.name.clone()];
    invocation_parts.extend(path.iter().cloned());
    let invocation = invocation_parts.join(" ");
    let visible = visible_children(node, false);
    let has_children = !visible.is_empty();
    let mut lines: Vec<String> = Vec::new();

    let title = if path.is_empty() {
        cli.name.clone()
    } else {
        invocation.clone()
    };
    let version_suffix = if path.is_empty() {
        match &cli.version {
            Some(v) => format!(" {}", painter.dim(&format!("v{v}"))),
            None => String::new(),
        }
    } else {
        String::new()
    };
    lines.push(format!("{}{}", painter.bold(&title), version_suffix));

    if let Some(description) = &node.description {
        lines.push(String::new());
        lines.extend(wrap_text(description, width));
    }

    let mut usage_parts = vec![invocation.clone()];
    if has_children {
        usage_parts.push("<command>".to_string());
    }
    for &idx in &node.positionals {
        let entry = &node.args[idx];
        usage_parts.push(positional_symbol(&entry.key, &entry.spec));
    }
    usage_parts.push("[options]".to_string());
    lines.push(String::new());
    lines.push(painter.bold(&format!("{}:", cli.root.messages.usage)));
    lines.push(format!("  {}", usage_parts.join(" ")));

    let mut command_rows: Vec<(String, String)> = visible
        .iter()
        .map(|child| {
            (
                child
                    .names
                    .first()
                    .cloned()
                    .unwrap_or_else(|| child.key.clone()),
                describe_command(child),
            )
        })
        .collect();
    if has_children && has_implicit_help(node) {
        command_rows.push(("help".to_string(), cli.root.messages.help_command.clone()));
    }
    lines.extend(render_section(
        &cli.root.messages.commands,
        &command_rows,
        painter,
        width,
    ));

    let argument_rows: Vec<(String, String)> = node
        .positionals
        .iter()
        .filter(|&&idx| !node.args[idx].spec.hidden)
        .map(|&idx| {
            let entry = &node.args[idx];
            (
                entry.key.clone(),
                entry.spec.description.clone().unwrap_or_default(),
            )
        })
        .collect();
    lines.extend(render_section(
        &cli.root.messages.arguments,
        &argument_rows,
        painter,
        width,
    ));

    lines.extend(render_section(
        &cli.root.messages.options,
        &option_rows(node),
        painter,
        width,
    ));

    let inherited_rows: Vec<(String, String)> = option_entries(&node.inherited_args)
        .into_iter()
        .filter(|entry| !entry.spec.hidden)
        .map(|entry| {
            (
                flag_label(&entry.key, &entry.spec),
                describe_option(&entry.key, &entry.spec),
            )
        })
        .collect();
    lines.extend(render_section(
        &cli.root.messages.inherited_options,
        &inherited_rows,
        painter,
        width,
    ));

    let example_rows: Vec<(String, String)> = node
        .examples
        .iter()
        .map(|(inv, desc)| (inv.clone(), desc.clone()))
        .collect();
    lines.extend(render_section(
        &cli.root.messages.examples,
        &example_rows,
        painter,
        width,
    ));

    if path.is_empty() && !cli.footer.is_empty() {
        lines.push(String::new());
        lines.extend(cli.footer.iter().cloned());
    }

    if has_children {
        lines.push(String::new());
        lines.extend(wrap_text(
            &cli.root.messages.help_hint_text(&cli.name),
            width,
        ));
    }

    Ok(lines.join("\n"))
}
