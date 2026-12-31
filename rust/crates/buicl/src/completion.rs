//! Shell completion generation.
//!
//! The command tree is already a complete description of what can be typed,
//! so the scripts are generated from it rather than maintained by hand. The
//! model (`CompletionTree`) is built once; each shell renderer only formats
//! what is in it, so a new shell never has to re-walk the tree.
//!
//! Port of `packages/completion` (model + bash/zsh/fish/powershell).

use crate::command::Shell;
use crate::compile::{CompiledCli, CompiledNode};
use crate::describe::{has_implicit_help, option_entries};
use crate::util::kebab;

/// Shells with a generator.
pub const SUPPORTED_SHELLS: [Shell; 4] = [Shell::Bash, Shell::Zsh, Shell::Fish, Shell::Powershell];

/// One option as a shell should offer it.
#[derive(Debug, Clone)]
pub struct CompletionOption {
    pub name: String,
    pub short: Option<char>,
    pub description: String,
    pub takes_value: bool,
    pub choices: Vec<String>,
}

/// One subcommand as a shell should offer it.
#[derive(Debug, Clone)]
pub struct CompletionCommand {
    /// Canonical name or alias, as typed.
    pub token: String,
    pub description: String,
}

/// One level of the tree, flattened for rendering.
#[derive(Debug, Clone)]
pub struct CompletionLevel {
    pub path: Vec<String>,
    /// Canonical name followed by aliases, for shells that match any of them.
    pub names: Vec<String>,
    pub commands: Vec<CompletionCommand>,
    pub options: Vec<CompletionOption>,
}

/// A parent-path → token → canonical-path transition.
#[derive(Debug, Clone)]
pub struct CompletionEdge {
    pub from: Vec<String>,
    pub token: String,
    pub to: Vec<String>,
}

/// Everything a renderer needs: no renderer touches the compiled tree.
#[derive(Debug, Clone)]
pub struct CompletionTree {
    pub levels: Vec<CompletionLevel>,
    pub edges: Vec<CompletionEdge>,
    pub has_positionals: bool,
    /// Whether the CLI declared a dynamic completion provider.
    pub has_dynamic: bool,
}

fn completion_options(node: &CompiledNode) -> Vec<CompletionOption> {
    let mut options = Vec::new();

    for entry in option_entries(&node.args) {
        let spec = &entry.spec;
        if spec.hidden {
            continue;
        }
        let long = kebab(&entry.key);
        options.push(CompletionOption {
            name: format!("--{long}"),
            short: spec.short,
            description: spec.description.clone().unwrap_or_default(),
            takes_value: !matches!(
                spec.kind,
                crate::arg::ArgKind::Boolean | crate::arg::ArgKind::Count
            ),
            choices: if spec.kind == crate::arg::ArgKind::String {
                spec.choices.clone().unwrap_or_default()
            } else {
                Vec::new()
            },
        });

        if spec.kind == crate::arg::ArgKind::Boolean && spec.negatable {
            options.push(CompletionOption {
                name: format!("--no-{long}"),
                short: None,
                description: format!("negate --{long}"),
                takes_value: false,
                choices: Vec::new(),
            });
        }
    }

    options
}

fn walk(
    node: &CompiledNode,
    path: Vec<String>,
    levels: &mut Vec<CompletionLevel>,
    edges: &mut Vec<CompletionEdge>,
) -> bool {
    let mut has_positionals = !node.positionals.is_empty();

    let mut commands: Vec<CompletionCommand> = Vec::new();
    for child in &node.child_list {
        // Hidden commands stay runnable (their level is still built below)
        // but are not offered, matching help and the manpage.
        if child.hidden {
            continue;
        }
        for token in &child.names {
            commands.push(CompletionCommand {
                token: token.clone(),
                description: child.description.clone().unwrap_or_default(),
            });
        }
    }
    // `help <command>` is a routing shortcut rather than a tree node, so it
    // is added by hand; the walk accepts it at every group.
    if has_implicit_help(node) {
        commands.push(CompletionCommand {
            token: "help".to_string(),
            description: node.messages.help_command.clone(),
        });
    }

    levels.push(CompletionLevel {
        path: path.clone(),
        names: node.names.clone(),
        commands,
        options: completion_options(node),
    });

    for child in &node.child_list {
        let mut to = path.clone();
        to.push(child.key.clone());
        for token in &child.names {
            edges.push(CompletionEdge {
                from: path.clone(),
                token: token.clone(),
                to: to.clone(),
            });
        }
        if walk(child, to, levels, edges) {
            has_positionals = true;
        }
    }

    has_positionals
}

/// Flatten the compiled CLI into the renderer-facing model.
pub fn build_completion_tree(cli: &CompiledCli) -> CompletionTree {
    let mut levels = Vec::new();
    let mut edges = Vec::new();
    let has_positionals = walk(&cli.root, Vec::new(), &mut levels, &mut edges);

    CompletionTree {
        levels,
        edges,
        has_positionals,
        has_dynamic: cli.complete.is_some(),
    }
}

/// A shell-safe function name for the CLI.
fn function_name(name: &str) -> String {
    let mut out = String::from("_");
    for ch in name.chars() {
        out.push(if ch.is_ascii_alphanumeric() || ch == '_' {
            ch
        } else {
            '_'
        });
    }
    out
}

/// The `path:token` key bash and zsh match transitions on.
fn case_label(path: &[String], token: &str) -> String {
    if path.is_empty() {
        format!(":{token}")
    } else {
        format!("{}:{token}", path.join(" "))
    }
}

/// Option spellings that consume the following word, for one resolved level.
struct ValueOptionSet<'a> {
    /// Canonical command path this set is in scope at.
    path: &'a [String],
    /// Exact words taking a separate value: `--mode`, `-m`.
    exact: Vec<String>,
    /// Every value-taking short character, for matching a bundle's last char.
    short_chars: String,
}

/// Value-taking options grouped by the level whose path walk is at that path.
///
/// The generated path walk has to skip an option's value, otherwise a value
/// that happens to equal a subcommand name (`--env prod` where `prod` is a
/// command) descends into that command and offers the wrong level.
fn value_options_by_path(tree: &CompletionTree) -> Vec<ValueOptionSet<'_>> {
    let mut sets = Vec::new();
    for level in &tree.levels {
        let taking: Vec<&CompletionOption> =
            level.options.iter().filter(|o| o.takes_value).collect();
        if taking.is_empty() {
            continue;
        }

        let mut exact = Vec::new();
        let mut short_chars = String::new();
        for option in &taking {
            exact.push(option.name.clone());
            if let Some(short) = option.short {
                exact.push(format!("-{short}"));
                short_chars.push(short);
            }
        }

        sets.push(ValueOptionSet {
            path: &level.path,
            exact,
            short_chars,
        });
    }
    sets
}

fn escape_with(text: &str, chars: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for ch in text.chars() {
        if chars.contains(ch) {
            out.push('\\');
        }
        out.push(ch);
    }
    out
}

/// Value completion for options with a fixed choice list, bash/zsh style keys.
fn choice_keys<'a>(level: &'a CompletionLevel, option: &'a CompletionOption) -> Vec<String> {
    let mut keys = vec![format!("\"{}:{}\"", level.path.join(" "), option.name)];
    if let Some(short) = option.short {
        keys.push(format!("\"{}:-{}\"", level.path.join(" "), short));
    }
    keys
}

// ---------------------------------------------------------------- bash

/// Escape text that ends up inside a double-quoted bash string.
fn bash_word(text: &str) -> String {
    escape_with(text, "\\\"$`")
}

/// Escape text for `compgen -W`, which expands every word a second time.
fn compgen_word(text: &str) -> String {
    escape_with(text, "\\ \"'`$*?[]{}~!&|;<>#()")
}

/// Escape a declaration value for both expansions.
fn quote_word(text: &str) -> String {
    bash_word(&compgen_word(text))
}

fn bash_words(level: &CompletionLevel) -> String {
    level
        .commands
        .iter()
        .map(|c| c.token.clone())
        .chain(level.options.iter().map(|o| o.name.clone()))
        .map(|w| quote_word(&w))
        .collect::<Vec<_>>()
        .join(" ")
}

/// Render the per-path case that marks a value-taking option word.
fn bash_value_cases(tree: &CompletionTree) -> Vec<String> {
    let sets = value_options_by_path(tree);
    if sets.is_empty() {
        return Vec::new();
    }

    let mut lines = vec!["    case \"$path\" in".to_string()];
    for set in &sets {
        lines.push(format!("      \"{}\")", set.path.join(" ")));
        lines.push("        case \"$word\" in".to_string());
        let exact = set
            .exact
            .iter()
            .map(|token| format!("\"{token}\""))
            .collect::<Vec<_>>()
            .join("|");
        lines.push(format!("          {exact}) skip=1 ;;"));
        if !set.short_chars.is_empty() {
            // A bundled short option (`-vp`) consumes the next word only when
            // the value-taking char is last; an attached value (`-p8080`) ends
            // in data.
            lines.push(format!(
                "          -[a-zA-Z0-9]*[{}]) skip=1 ;;",
                set.short_chars
            ));
        }
        lines.push("        esac ;;".to_string());
    }
    lines.push("    esac".to_string());
    lines
}

fn render_bash(name: &str, tree: &CompletionTree) -> String {
    let fn_name = function_name(name);
    let mut lines: Vec<String> = vec![
        format!("# bash completion for {name} — generated by buicl"),
        format!("{fn_name}() {{"),
        format!(
            "  local cur path word i prev skip{}",
            if tree.has_dynamic { " dynamic" } else { "" }
        ),
        "  cur=\"${COMP_WORDS[COMP_CWORD]}\"".to_string(),
        "  prev=\"${COMP_WORDS[COMP_CWORD-1]}\"".to_string(),
        "  path=\"\"".to_string(),
        "  skip=0".to_string(),
        "  for ((i = 1; i < COMP_CWORD; i++)); do".to_string(),
        "    word=\"${COMP_WORDS[i]}\"".to_string(),
    ];

    lines.push("    if (( skip )); then skip=0; continue; fi".to_string());
    lines.extend(bash_value_cases(tree));
    lines.push("    if (( skip )); then continue; fi".to_string());
    lines.push("    case \"$path:$word\" in".to_string());

    for edge in &tree.edges {
        lines.push(format!(
            "      \"{}\") path=\"{}\" ;;",
            case_label(&edge.from, &edge.token),
            edge.to.join(" ")
        ));
    }

    lines.extend(["    esac".to_string(), "  done".to_string()]);

    if tree.has_dynamic {
        lines.push(format!(
            "  dynamic=$({name} __complete \"${{COMP_WORDS[@]:1}}\" 2>/dev/null)"
        ));
    }

    let mut choices: Vec<String> = Vec::new();
    for level in &tree.levels {
        for option in &level.options {
            if option.choices.is_empty() {
                continue;
            }
            let joined = option
                .choices
                .iter()
                .map(|c| quote_word(c))
                .collect::<Vec<_>>()
                .join(" ");
            for key in choice_keys(level, option) {
                choices.push(format!(
                    "    {key}) COMPREPLY=( $(compgen -W \"{joined}\" -- \"$cur\") ); return ;;"
                ));
            }
        }
    }
    if !choices.is_empty() {
        lines.push("  case \"$path:$prev\" in".to_string());
        lines.extend(choices);
        lines.push("  esac".to_string());
    }

    lines.push("  case \"$path\" in".to_string());

    for level in &tree.levels {
        let mut candidates = bash_words(level);
        if tree.has_dynamic {
            candidates = format!("{candidates} ${{dynamic}}");
        }
        // When there are no words at all, TS still emits the trailing space
        // before ${dynamic} via the template; replicate by construction.
        lines.push(format!(
            "    \"{}\") COMPREPLY=( $(compgen -W \"{candidates}\" -- \"$cur\") ) ;;",
            level.path.join(" ")
        ));
    }

    lines.extend([
        "  esac".to_string(),
        "}".to_string(),
        format!("complete -F {fn_name} {name}"),
        String::new(),
    ]);

    lines.join("\n")
}

// ---------------------------------------------------------------- zsh

/// Single-quote text for zsh, escaping embedded quotes the `'\''` way.
fn zsh_quote(text: &str) -> String {
    format!("'{}'", text.replace('\'', "'\\''"))
}

/// `name:description` entries cannot contain a raw colon or quote.
fn zsh_entry(token: &str, description: &str) -> String {
    let clean = description.replace(':', " -").replace('\n', " ");
    zsh_quote(&format!("{token}:{clean}"))
}

/// Render the per-path case that marks a value-taking option word.
fn zsh_value_cases(tree: &CompletionTree) -> Vec<String> {
    let sets = value_options_by_path(tree);
    if sets.is_empty() {
        return Vec::new();
    }

    let mut lines = vec!["      case \"$path\" in".to_string()];
    for set in &sets {
        lines.push(format!("        \"{}\")", set.path.join(" ")));
        lines.push("          case \"$word\" in".to_string());
        let exact = set
            .exact
            .iter()
            .map(|token| format!("\"{token}\""))
            .collect::<Vec<_>>()
            .join("|");
        lines.push(format!("            {exact}) skip=1 ;;"));
        if !set.short_chars.is_empty() {
            lines.push(format!(
                "            -[a-zA-Z0-9]*[{}]) skip=1 ;;",
                set.short_chars
            ));
        }
        lines.push("          esac ;;".to_string());
    }
    lines.push("      esac".to_string());
    lines
}

fn render_zsh(name: &str, tree: &CompletionTree) -> String {
    let fn_name = function_name(name);
    let mut lines: Vec<String> = vec![
        format!("#compdef {name}"),
        format!("# zsh completion for {name} — generated by buicl"),
        String::new(),
        format!("{fn_name}() {{"),
        format!(
            "  local -a commands options{}",
            if tree.has_dynamic { " dynamic" } else { "" }
        ),
        "  local path=\"\" word prev skip=0".to_string(),
        "  prev=\"${words[CURRENT-1]}\"".to_string(),
        "  if (( CURRENT > 2 )); then".to_string(),
        "    for word in \"${words[2,CURRENT-1]}\"; do".to_string(),
    ];

    lines.push("      if (( skip )); then skip=0; continue; fi".to_string());
    lines.extend(zsh_value_cases(tree));
    lines.push("      if (( skip )); then continue; fi".to_string());
    lines.push("      case \"$path:$word\" in".to_string());

    for edge in &tree.edges {
        lines.push(format!(
            "        \"{}\") path=\"{}\" ;;",
            case_label(&edge.from, &edge.token),
            edge.to.join(" ")
        ));
    }

    lines.extend([
        "      esac".to_string(),
        "    done".to_string(),
        "  fi".to_string(),
    ]);

    if tree.has_dynamic {
        lines.push(format!(
            "  dynamic=(${{(f)\"$({name} __complete \"${{(@)words[2,-1]}}\" 2>/dev/null)\"}})"
        ));
    }

    let mut choices: Vec<String> = Vec::new();
    for level in &tree.levels {
        for option in &level.options {
            if option.choices.is_empty() {
                continue;
            }
            let joined = option
                .choices
                .iter()
                .map(|c| zsh_quote(c))
                .collect::<Vec<_>>()
                .join(" ");
            for key in choice_keys(level, option) {
                choices.push(format!("    {key}) compadd -- {joined}; return ;;"));
            }
        }
    }
    if !choices.is_empty() {
        lines.push("  case \"$path:$prev\" in".to_string());
        lines.extend(choices);
        lines.push("  esac".to_string());
    }

    lines.push("  case \"$path\" in".to_string());

    for level in &tree.levels {
        let commands = level
            .commands
            .iter()
            .map(|c| zsh_entry(&c.token, &c.description))
            .collect::<Vec<_>>()
            .join(" ");
        let options = level
            .options
            .iter()
            .map(|o| zsh_entry(&o.name, &o.description))
            .collect::<Vec<_>>()
            .join(" ");

        lines.push(format!("    \"{}\")", level.path.join(" ")));
        lines.push(format!("      commands=({commands})"));
        lines.push(format!("      options=({options})"));
        lines.push("      ;;".to_string());
    }

    lines.extend([
        "  esac".to_string(),
        "  (( ${#commands} )) && _describe -t commands 'command' commands".to_string(),
        "  (( ${#options} )) && _describe -t options 'option' options".to_string(),
    ]);

    if tree.has_dynamic {
        lines.push("  (( ${#dynamic} )) && compadd -- \"${dynamic[@]}\"".to_string());
    }

    lines.extend([
        "}".to_string(),
        String::new(),
        format!("{fn_name} \"$@\""),
        String::new(),
    ]);

    lines.join("\n")
}

// ---------------------------------------------------------------- fish

// Fish only honours `\'` and `\\` inside single quotes, so the backslash has
// to be escaped first: a value ending in `\` would otherwise escape the
// closing quote and let the rest of the value run as shell syntax.
fn fish_quote(text: &str) -> String {
    format!(
        "'{}'",
        text.replace('\\', "\\\\")
            .replace('\'', "\\'")
            .replace('\n', " ")
    )
}

/// Quote one completion candidate for the inner list `complete -a` parses.
fn fish_word(text: &str) -> String {
    format!(
        "'{}'",
        text.replace('\\', "\\\\")
            .replace('\'', "\\'")
            .replace("\r\n", " ")
            .replace('\n', " ")
    )
}

fn render_fish(name: &str, tree: &CompletionTree) -> String {
    let mut lines: Vec<String> = vec![format!("# fish completion for {name} — generated by buicl")];

    if !tree.has_positionals {
        lines.push(format!("complete -c {name} -f"));
    }

    for level in &tree.levels {
        let condition = if level.path.is_empty() {
            "__fish_use_subcommand".to_string()
        } else {
            format!("__fish_seen_subcommand_from {}", level.names.join(" "))
        };

        for command in &level.commands {
            lines.push(format!(
                "complete -c {name} -n {} -a {} -d {}",
                fish_quote(&condition),
                fish_quote(&command.token),
                fish_quote(&command.description)
            ));
        }

        for option in &level.options {
            let mut parts: Vec<String> = vec![format!("complete -c {name}")];
            if !level.path.is_empty() {
                // Root options stay available everywhere.
                parts.push(format!("-n {}", fish_quote(&condition)));
            }
            parts.push(format!("-l {}", &option.name[2..]));
            if let Some(short) = option.short {
                parts.push(format!("-s {short}"));
            }
            if option.takes_value {
                parts.push("-r".to_string());
            }
            if option.takes_value && !option.choices.is_empty() {
                let joined = option
                    .choices
                    .iter()
                    .map(|c| fish_word(c))
                    .collect::<Vec<_>>()
                    .join(" ");
                parts.push(format!("-a {}", fish_quote(&joined)));
            }
            if !option.description.is_empty() {
                parts.push(format!("-d {}", fish_quote(&option.description)));
            }
            lines.push(parts.join(" "));
        }
    }

    if tree.has_dynamic {
        lines.push(format!(
            "complete -c {name} -a \"({name} __complete (commandline -opc)[2..-1] (commandline -ct))\""
        ));
    }

    lines.push(String::new());
    lines.join("\n")
}

// ---------------------------------------------------------------- powershell

/// Quote a value as a PowerShell single-quoted string.
fn ps_quote(text: &str) -> String {
    format!("'{}'", text.replace('\'', "''"))
}

/// Candidate words for one level: commands, options and their negations.
fn ps_words(level: &CompletionLevel) -> String {
    level
        .commands
        .iter()
        .map(|c| ps_quote(&c.token))
        .chain(level.options.iter().map(|o| ps_quote(&o.name)))
        .collect::<Vec<_>>()
        .join(", ")
}

/// Build the per-path option-arity switch that flags a word whose value is the
/// next token, so the path walk does not descend when that value names a command.
fn powershell_value_skip(tree: &CompletionTree) -> Vec<String> {
    let sets = value_options_by_path(tree);
    if sets.is_empty() {
        return Vec::new();
    }

    let mut lines = vec!["        switch ($path) {".to_string()];
    for set in &sets {
        // Exact spellings are comma-joined without spaces, matching the TS
        // renderer's `@('--port','-p')` array literal.
        let exact = set
            .exact
            .iter()
            .map(|token| ps_quote(token))
            .collect::<Vec<_>>()
            .join(",");
        let mut checks = vec![format!("$word -cin @({exact})")];
        if !set.short_chars.is_empty() {
            // A bundled short (`-vp`) takes a separate value only when its
            // last char is the value-taking short; an attached value (`-p8080`)
            // ends in data.
            checks.push(format!(
                "$word -cmatch '^-[A-Za-z0-9]*[{}]$'",
                set.short_chars
            ));
        }
        lines.push(format!(
            "            {} {{ if ({}) {{ $skipValue = $true }} }}",
            ps_quote(&set.path.join(" ")),
            checks.join(" -or ")
        ));
    }
    lines.push("        }".to_string());
    lines.push("        if ($skipValue) { continue }".to_string());
    lines
}

fn render_powershell(name: &str, tree: &CompletionTree) -> String {
    let mut lines: Vec<String> = vec![
        format!("# powershell completion for {name} — generated by buicl"),
        format!("Register-ArgumentCompleter -Native -CommandName {} -ScriptBlock {{", ps_quote(name)),
        "    param($wordToComplete, $commandAst, $cursorPosition)".to_string(),
        String::new(),
        "    $words = @($commandAst.CommandElements | ForEach-Object { $_.ToString() } | Select-Object -Skip 1)".to_string(),
        "    $partial = $words.Count -gt 0 -and $words[-1] -eq $wordToComplete".to_string(),
        "    $complete = @($words)".to_string(),
        "    if ($partial -and $complete.Count -gt 0) {".to_string(),
        "        $complete = @($complete | Select-Object -First ($complete.Count - 1))".to_string(),
        "    }".to_string(),
        String::new(),
        "    $path = ''".to_string(),
        "    $skipValue = $false".to_string(),
        "    foreach ($word in $complete) {".to_string(),
    ];

    lines.push("        if ($skipValue) { $skipValue = $false; continue }".to_string());
    lines.extend(powershell_value_skip(tree));
    lines.push("        switch (\"$path $word\") {".to_string());

    for edge in &tree.edges {
        let label = format!("{} {}", edge.from.join(" "), edge.token);
        lines.push(format!(
            "            {} {{ $path = {} }}",
            ps_quote(&label),
            ps_quote(&edge.to.join(" "))
        ));
    }

    lines.extend([
        "        }".to_string(),
        "    }".to_string(),
        String::new(),
        "    $prev = if ($complete.Count -gt 0) { $complete[-1] } else { '' }".to_string(),
        "    $candidates = @()".to_string(),
        "    switch (\"$path $prev\") {".to_string(),
    ]);

    for level in &tree.levels {
        for option in &level.options {
            if option.choices.is_empty() {
                continue;
            }
            let prefix = level.path.join(" ");
            let mut keys = vec![format!("{prefix} {}", option.name)];
            if let Some(short) = option.short {
                keys.push(format!("{prefix} -{short}"));
            }
            let joined = option
                .choices
                .iter()
                .map(|c| ps_quote(c))
                .collect::<Vec<_>>()
                .join(", ");
            for key in keys {
                lines.push(format!(
                    "        {} {{ $candidates = @({joined}) }}",
                    ps_quote(&key)
                ));
            }
        }
    }

    lines.extend([
        "    }".to_string(),
        String::new(),
        "    if ($candidates.Count -eq 0) {".to_string(),
        "        switch ($path) {".to_string(),
    ]);

    for level in &tree.levels {
        lines.push(format!(
            "            {} {{ $candidates = @({}) }}",
            ps_quote(&level.path.join(" ")),
            ps_words(level)
        ));
    }

    lines.extend(["        }".to_string(), "    }".to_string()]);

    if tree.has_dynamic {
        lines.push(format!(
            "    $candidates += & {} __complete @complete $wordToComplete 2>$null",
            ps_quote(name)
        ));
    }

    lines.extend([
        "    $candidates | Where-Object { $_ -like \"$wordToComplete*\" } | ForEach-Object {".to_string(),
        "        [System.Management.Automation.CompletionResult]::new($_, $_, 'ParameterValue', $_)".to_string(),
        "    }".to_string(),
        "}".to_string(),
        String::new(),
    ]);

    lines.join("\n")
}

/// Render a completion script for one shell.
pub fn render_completion(cli: &CompiledCli, shell: Shell) -> String {
    let tree = build_completion_tree(cli);
    match shell {
        Shell::Bash => render_bash(&cli.name, &tree),
        Shell::Zsh => render_zsh(&cli.name, &tree),
        Shell::Fish => render_fish(&cli.name, &tree),
        Shell::Powershell => render_powershell(&cli.name, &tree),
    }
}
