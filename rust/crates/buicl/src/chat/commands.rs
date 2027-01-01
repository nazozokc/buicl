//! Built-in slash commands and slash-line resolution.

use super::types::SystemTone;

/// A user-registered slash command.
#[derive(Clone)]
pub struct SlashCommand {
    pub name: String,
    pub aliases: Vec<String>,
    pub description: String,
    pub run: fn(&str) -> SlashOutcome,
}

/// Result of one slash command invocation.
pub enum SlashOutcome {
    Continue,
    Clear,
    Exit,
    Notice {
        text: String,
        tone: Option<SystemTone>,
    },
}

/// Result of resolving a submitted line against the command registry.
pub enum SlashResolution {
    /// Matched command with its arguments.
    Matched { command: SlashCommand, args: String },
    /// Unknown command name.
    Unknown { name: String },
}

/// Render the `/help` listing as plain lines.
pub fn help_text(commands: &[SlashCommand]) -> String {
    let mut out = String::from("Commands:\n");
    for command in commands {
        let mut names = vec![format!("/{}", command.name)];
        for alias in &command.aliases {
            names.push(format!("/{}", alias));
        }
        out.push_str(&format!(
            "  {} - {}\n",
            names.join(", "),
            command.description
        ));
    }
    out
}

/// Build the command registry: `/help`, `/clear`, `/exit` plus caller commands.
/// Caller commands cannot shadow the built-in names; duplicates are ignored.
pub fn create_commands(extra: &[SlashCommand]) -> Vec<SlashCommand> {
    let builtin_names = ["help", "clear", "exit", "quit", "q", "?"];
    let user: Vec<SlashCommand> = extra
        .iter()
        .filter(|command| !builtin_names.contains(&command.name.to_lowercase().as_str()))
        .cloned()
        .collect();
    let all = vec![
        SlashCommand {
            name: "help".to_string(),
            aliases: vec!["?".to_string()],
            description: "Show available commands".to_string(),
            run: builtin_help,
        },
        SlashCommand {
            name: "clear".to_string(),
            aliases: vec![],
            description: "Clear the conversation".to_string(),
            run: builtin_clear,
        },
        SlashCommand {
            name: "exit".to_string(),
            aliases: vec!["quit".to_string(), "q".to_string()],
            description: "Exit the chat".to_string(),
            run: builtin_exit,
        },
    ];
    let mut all = all;
    all.extend(user);
    all
}

fn builtin_help(_: &str) -> SlashOutcome {
    // The help text is produced by `help_text` at render time.
    SlashOutcome::Continue
}

fn builtin_clear(_: &str) -> SlashOutcome {
    SlashOutcome::Clear
}

fn builtin_exit(_: &str) -> SlashOutcome {
    SlashOutcome::Exit
}

/// Parse a line as a slash command.
pub fn resolve_slash(input: &str, commands: &[SlashCommand]) -> Option<SlashResolution> {
    let trimmed = input.trim();
    if !trimmed.starts_with('/') {
        return None;
    }
    let space = trimmed.find(char::is_whitespace);
    let (raw_name, args) = match space {
        None => (trimmed[1..].to_string(), String::new()),
        Some(at) => (
            trimmed[1..at].to_string(),
            trimmed[at + 1..].trim().to_string(),
        ),
    };
    let name = raw_name.to_lowercase();
    let command = commands.iter().find(|candidate| {
        candidate.name.to_lowercase() == name
            || candidate
                .aliases
                .iter()
                .any(|alias| alias.to_lowercase() == name)
    });
    match command {
        Some(command) => Some(SlashResolution::Matched {
            command: command.clone(),
            args,
        }),
        None => Some(SlashResolution::Unknown { name: raw_name }),
    }
}

/// Commands whose name or alias starts with the current slash token.
pub fn match_commands(draft: &str, commands: &[SlashCommand]) -> Vec<SlashCommand> {
    let trimmed = draft.trim_start();
    if !trimmed.starts_with('/') || trimmed[1..].contains(char::is_whitespace) {
        return Vec::new();
    }
    let prefix = trimmed[1..].to_lowercase();
    if prefix.is_empty() {
        return commands.to_vec();
    }
    commands
        .iter()
        .filter(|command| {
            command.name.to_lowercase().starts_with(&prefix)
                || command
                    .aliases
                    .iter()
                    .any(|alias| alias.to_lowercase().starts_with(&prefix))
        })
        .cloned()
        .collect()
}
