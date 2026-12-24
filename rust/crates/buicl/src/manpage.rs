//! Manpage rendering: one roff page describing the whole command tree.
//!
//! Like help, this is a pure string builder. Global options are listed once
//! at the root; each command section shows only the options that command
//! declares. Port of `packages/manpage`.

use std::collections::HashSet;
use std::fmt;

use crate::arg::ArgKind;
use crate::command::ManpageOptions;
use crate::compile::{CompiledCli, CompiledNode};
use crate::describe::{
    has_implicit_help, is_optional_positional, option_entries, visible_children,
};
use crate::util::kebab;

/// Manual section used when the caller does not choose one.
const DEFAULT_SECTION: u32 = 1;

/// Raised for an invalid manpage section, mirroring TS's `RangeError`.
#[derive(Debug, Clone)]
pub struct ManpageSectionError {
    message: String,
}

impl ManpageSectionError {
    pub fn new(section: u32) -> Self {
        ManpageSectionError {
            message: format!("manpage section must be a positive integer (got {section})"),
        }
    }
}

impl fmt::Display for ManpageSectionError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for ManpageSectionError {}

// --------------------------------------------------------------- roff

/// Quote a field for a roff macro line, flattening newlines.
fn quote(text: &str) -> String {
    let mut flattened = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(ch) = chars.next() {
        if ch == '\r' || ch == '\n' {
            flattened.push(' ');
            while matches!(chars.peek(), Some('\r' | '\n')) {
                chars.next();
            }
        } else {
            flattened.push(ch);
        }
    }
    format!(
        "\"{}\"",
        flattened.replace('\\', "\\\\").replace('"', "\\(dq")
    )
}

/// Escape text for roff: backslashes, line-leading control characters, hyphens.
fn escape_text(text: &str) -> String {
    let escaped = text.replace('\\', "\\e");
    let mut out = String::with_capacity(escaped.len());
    for (i, line) in escaped.split('\n').enumerate() {
        if i > 0 {
            out.push('\n');
        }
        if line.starts_with('.') || line.starts_with('\'') {
            out.push_str("\\&");
        }
        out.push_str(line);
    }
    out.replace('-', "\\-")
}

/// Bold text.
fn bold(text: &str) -> String {
    format!("\\fB{text}\\fP")
}

/// Italic text.
fn italic(text: &str) -> String {
    format!("\\fI{text}\\fP")
}

/// Escape a literal flag such as `--dry-run`.
fn flag(text: &str) -> String {
    text.replace('-', "\\-")
}

// ------------------------------------------------------------- structure

fn option_label(key: &str, spec: &crate::arg::ArgSpec) -> String {
    let short = match spec.short {
        Some(short) => format!("{}, ", flag(&format!("-{short}"))),
        None => String::new(),
    };
    let long = flag(&format!("--{}", kebab(key)));
    // A custom type knows what it parses: help already prints its placeholder.
    let placeholder = if spec.kind == ArgKind::Custom {
        spec.placeholder.as_deref().unwrap_or("value")
    } else {
        "value"
    };
    let label = italic(&format!("<{placeholder}>"));
    let value = if matches!(spec.kind, ArgKind::Boolean | ArgKind::Count) {
        String::new()
    } else if spec.multiple {
        format!(" {label}...")
    } else {
        format!(" {label}")
    };
    format!("{}{value}", bold(&format!("{short}{long}")))
}

fn positional_label(key: &str, spec: &crate::arg::ArgSpec) -> String {
    let suffix = if spec.multiple { "..." } else { "" };
    italic(&format!("<{key}>{suffix}"))
}

fn synopsis(
    cli: &CompiledCli,
    node: &CompiledNode,
    path: &[String],
    include_hidden: bool,
) -> String {
    let mut invocation = vec![cli.name.clone()];
    invocation.extend(path.iter().cloned());
    let mut parts: Vec<String> = vec![bold(&flag(&invocation.join(" ")))];

    if !visible_children(node, include_hidden).is_empty() {
        parts.push(format!("[{}]", italic("command")));
    }

    for &idx in &node.positionals {
        let entry = &node.args[idx];
        let label = positional_label(&entry.key, &entry.spec);
        parts.push(if is_optional_positional(&entry.spec) {
            format!("[{label}]")
        } else {
            label
        });
    }

    parts.push(format!("[{}]", italic("options")));
    parts.join(" ")
}

fn render_options(entries: &[(&String, &crate::arg::ArgSpec)]) -> Vec<String> {
    let mut lines = Vec::new();
    for (key, spec) in entries {
        lines.extend([".TP".to_string(), option_label(key, spec)]);
        let mut notes: Vec<String> = Vec::new();
        if spec.deprecated.is_some() {
            notes.push("(deprecated)".to_string());
        }
        if spec.kind == ArgKind::Boolean && spec.negatable {
            notes.push(format!("[--no-{}]", kebab(key)));
        }
        let mut parts: Vec<String> = Vec::new();
        if let Some(desc) = &spec.description {
            if !desc.is_empty() {
                parts.push(desc.clone());
            }
        }
        parts.extend(notes);
        let description = parts.join(" ");
        lines.push(if description.is_empty() {
            "\\&".to_string()
        } else {
            escape_text(&description)
        });
    }
    lines
}

fn render_examples(examples: &[(String, String)]) -> Vec<String> {
    if examples.is_empty() {
        return Vec::new();
    }

    let mut lines: Vec<String> = vec![".PP".to_string(), bold("EXAMPLES")];
    for (invocation, description) in examples {
        // An example is free-form text: escape it like a description so a
        // backslash or a line starting with `.` cannot inject roff requests.
        lines.extend([".TP".to_string(), bold(&escape_text(invocation))]);
        lines.push(if description.is_empty() {
            "\\&".to_string()
        } else {
            escape_text(description)
        });
    }
    lines
}

fn command_list(title: &str, children: &[&CompiledNode], top_level: bool) -> Vec<String> {
    if children.is_empty() {
        return Vec::new();
    }

    let mut lines: Vec<String> = if top_level {
        vec![format!(".SH {title}")]
    } else {
        vec![".PP".to_string(), bold(title)]
    };

    for child in children {
        let name = child
            .names
            .first()
            .cloned()
            .unwrap_or_else(|| child.key.clone());
        let aliases: Vec<String> = child.names.iter().skip(1).cloned().collect();
        let tag = if aliases.is_empty() {
            bold(&flag(&name))
        } else {
            let joined = aliases
                .iter()
                .map(|a| flag(a))
                .collect::<Vec<_>>()
                .join(", ");
            format!("{} (aliases: {joined})", bold(&flag(&name)))
        };
        lines.extend([".TP".to_string(), tag]);
        let deprecated = if child.deprecated.is_some() {
            " (deprecated)"
        } else {
            ""
        };
        let description = format!(
            "{}{deprecated}",
            child.description.clone().unwrap_or_default()
        );
        lines.push(if description.is_empty() {
            "\\&".to_string()
        } else {
            escape_text(&description)
        });
    }

    lines
}

/// Every environment variable a declaration binds, in tree order, once each.
fn environment_entries(cli: &CompiledCli, include_hidden: bool) -> Vec<(String, String)> {
    let mut seen: HashSet<String> = HashSet::new();
    let mut entries: Vec<(String, String)> = Vec::new();

    fn visit(
        node: &CompiledNode,
        path: Vec<String>,
        include_hidden: bool,
        seen: &mut HashSet<String>,
        entries: &mut Vec<(String, String)>,
    ) {
        for entry in option_entries(&node.args) {
            let spec = &entry.spec;
            if spec.env.is_empty() {
                continue;
            }
            for name in &spec.env {
                if seen.contains(name) {
                    continue;
                }
                seen.insert(name.clone());
                let mut label_parts = path.clone();
                label_parts.push(format!("--{}", kebab(&entry.key)));
                let label = label_parts.join(" ");
                let description = match &spec.description {
                    Some(d) if !d.is_empty() => format!("{d} ({label})"),
                    _ => label,
                };
                entries.push((name.clone(), description));
            }
        }
        for child in visible_children(node, include_hidden) {
            let mut child_path = path.clone();
            child_path.push(
                child
                    .names
                    .first()
                    .cloned()
                    .unwrap_or_else(|| child.key.clone()),
            );
            visit(child, child_path, include_hidden, seen, entries);
        }
    }

    visit(
        &cli.root,
        Vec::new(),
        include_hidden,
        &mut seen,
        &mut entries,
    );
    entries
}

fn append_command(
    lines: &mut Vec<String>,
    cli: &CompiledCli,
    node: &CompiledNode,
    path: Vec<String>,
    include_hidden: bool,
) {
    lines.extend([
        format!(".SS {}", quote(&path.join(" "))),
        synopsis(cli, node, &path, include_hidden),
    ]);

    if let Some(description) = &node.description {
        lines.extend([".PP".to_string(), escape_text(description)]);
    }

    let children = visible_children(node, include_hidden);
    lines.extend(command_list("SUBCOMMANDS", &children, false));
    if has_implicit_help(node) {
        if children.is_empty() {
            lines.extend([".PP".to_string(), bold("SUBCOMMANDS")]);
        }
        lines.extend([
            ".TP".to_string(),
            bold("help"),
            node.messages.help_command.clone(),
        ]);
    }

    if !node.positionals.is_empty() {
        lines.extend([".PP".to_string(), bold("ARGUMENTS")]);
        for &idx in &node.positionals {
            let entry = &node.args[idx];
            lines.extend([".TP".to_string(), positional_label(&entry.key, &entry.spec)]);
            lines.push(match &entry.spec.description {
                Some(desc) => escape_text(desc),
                None => "\\&".to_string(),
            });
        }
    }

    let own: Vec<(&String, &crate::arg::ArgSpec)> = option_entries(&node.own_args)
        .iter()
        .map(|e| (&e.key, &e.spec))
        .collect();
    let options = render_options(&own);
    if !options.is_empty() {
        lines.extend([".PP".to_string(), bold("OPTIONS")]);
        lines.extend(options);
    }

    lines.extend(render_examples(&node.examples));

    for child in children {
        let mut child_path = path.clone();
        child_path.push(child.key.clone());
        append_command(lines, cli, child, child_path, include_hidden);
    }
}

/// Render one roff manpage for the whole CLI.
pub fn render_manpage(
    cli: &CompiledCli,
    options: &ManpageOptions,
) -> Result<String, ManpageSectionError> {
    let section = options.section.unwrap_or(DEFAULT_SECTION);
    if section < 1 {
        return Err(ManpageSectionError::new(section));
    }

    let include_hidden = options.include_hidden;
    let date = options.date.as_deref().unwrap_or("");
    let source_owned;
    let source = match &options.source {
        Some(source) => source.as_str(),
        None => {
            source_owned = match &cli.version {
                Some(v) => format!("{} {v}", cli.name),
                None => cli.name.clone(),
            };
            &source_owned
        }
    };
    let manual = options.manual.as_deref().unwrap_or(&cli.name);
    let mut lines: Vec<String> = Vec::new();

    lines.push(format!(
        ".TH {} {} {} {} {}",
        quote(&cli.name.to_uppercase()),
        quote(&section.to_string()),
        quote(date),
        quote(source),
        quote(manual)
    ));

    lines.push(".SH NAME".to_string());
    lines.push(match &cli.root.description {
        Some(description) => {
            format!(
                "{} \\- {}",
                escape_text(&cli.name),
                escape_text(description)
            )
        }
        None => escape_text(&cli.name),
    });

    lines.extend([
        ".SH SYNOPSIS".to_string(),
        synopsis(cli, &cli.root, &[], include_hidden),
    ]);

    let has_globals = !cli.global_args.is_empty();
    match &cli.root.description {
        Some(description) => {
            lines.extend([".SH DESCRIPTION".to_string(), escape_text(description)]);
            if has_globals {
                lines.extend([
                    ".PP".to_string(),
                    "Global options apply to every command.".to_string(),
                ]);
            }
        }
        None => {
            if has_globals {
                lines.extend([
                    ".SH DESCRIPTION".to_string(),
                    "Global options apply to every command.".to_string(),
                ]);
            }
        }
    }

    let children = visible_children(&cli.root, include_hidden);
    let mut commands = command_list("COMMANDS", &children, true);
    if !commands.is_empty() && !cli.root.children.contains_key("help") {
        commands.extend([
            ".TP".to_string(),
            bold("help"),
            cli.root.messages.help_command.clone(),
        ]);
    }
    lines.extend(commands);

    let root_options: Vec<(&String, &crate::arg::ArgSpec)> = option_entries(&cli.root.args)
        .iter()
        .map(|e| (&e.key, &e.spec))
        .collect();
    let option_lines = render_options(&root_options);
    if !option_lines.is_empty() {
        lines.push(".SH OPTIONS".to_string());
        lines.extend(option_lines);
    }

    lines.extend(render_examples(&cli.root.examples));

    for child in &children {
        append_command(
            &mut lines,
            cli,
            child,
            vec![child.key.clone()],
            include_hidden,
        );
    }

    let environment = environment_entries(cli, include_hidden);
    if !environment.is_empty() {
        lines.push(".SH ENVIRONMENT".to_string());
        for (name, description) in &environment {
            lines.extend([".TP".to_string(), bold(name), escape_text(description)]);
        }
    }

    if !options.files.is_empty() {
        lines.push(".SH FILES".to_string());
        for (path, description) in &options.files {
            lines.extend([
                ".TP".to_string(),
                bold(&escape_text(path)),
                escape_text(description),
            ]);
        }
    }

    lines.extend([
        ".SH EXIT STATUS".to_string(),
        ".TP".to_string(),
        bold("0"),
        "Success.".to_string(),
        ".TP".to_string(),
        bold("1"),
        "Runtime error, or an invocation that is missing a command.".to_string(),
        ".TP".to_string(),
        bold("2"),
        "Usage error.".to_string(),
    ]);

    if !cli.footer.is_empty() {
        lines.push(".SH SEE ALSO".to_string());
        lines.extend(cli.footer.iter().map(|f| escape_text(f)));
    }

    lines.push(String::new());
    Ok(lines.join("\n"))
}
