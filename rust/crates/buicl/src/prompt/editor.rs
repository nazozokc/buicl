//! The external `editor` prompt: open a temp file in `$VISUAL`/`$EDITOR`.

use std::sync::Arc;

use super::text::MultilineOptions;
use super::{PromptError, PromptResult, PromptSession};
// --------------------------------------------------------------- editor

/// Options for `editor`.
#[derive(Default)]
pub struct EditorOptions {
    /// Editor command, split like a shell line. Defaults to `$VISUAL`, then `$EDITOR`.
    pub command: Option<String>,
    /// Initial buffer.
    pub default: Option<String>,
    /// Temporary file suffix. Defaults to `.txt`.
    pub extension: Option<String>,
    /// Terminator for the multiline fallback. Defaults to `.`.
    pub end: Option<String>,
    /// Return an error message to reject the value and open the editor again.
    pub validate: Option<Arc<dyn Fn(&str) -> Option<String> + Send + Sync>>,
}

impl EditorOptions {
    pub fn new() -> Self {
        EditorOptions::default()
    }
    pub fn command(mut self, command: impl Into<String>) -> Self {
        self.command = Some(command.into());
        self
    }
    pub fn default_value(mut self, value: impl Into<String>) -> Self {
        self.default = Some(value.into());
        self
    }
    pub fn extension(mut self, extension: impl Into<String>) -> Self {
        self.extension = Some(extension.into());
        self
    }
    pub fn end(mut self, end: impl Into<String>) -> Self {
        self.end = Some(end.into());
        self
    }
    pub fn validate<F>(mut self, validate: F) -> Self
    where
        F: Fn(&str) -> Option<String> + Send + Sync + 'static,
    {
        self.validate = Some(Arc::new(validate));
        self
    }
}

/// Split a command line into arguments, honouring single and double quotes.
fn split_command(command: &str) -> Vec<String> {
    let mut parts: Vec<String> = Vec::new();
    let mut current = String::new();
    let mut quote: Option<char> = None;
    let mut started = false;

    for ch in command.chars() {
        match quote {
            Some(q) => {
                if ch == q {
                    quote = None;
                } else {
                    current.push(ch);
                }
            }
            None if ch == '"' || ch == '\'' => {
                quote = Some(ch);
                started = true;
            }
            None if ch.is_whitespace() => {
                if started {
                    parts.push(std::mem::take(&mut current));
                    started = false;
                }
            }
            None => {
                current.push(ch);
                started = true;
            }
        }
    }
    if started {
        parts.push(current);
    }
    parts
}

/// Editors end the file with a newline; the prompt value should not keep it.
fn strip_trailing_newline(value: &str) -> String {
    let mut out = value.to_string();
    if out.ends_with('\n') {
        out.pop();
        if out.ends_with('\r') {
            out.pop();
        }
    }
    out
}

impl<'a> PromptSession<'a> {
    /// Read text through `$VISUAL` / `$EDITOR` (or `options.command`).
    ///
    /// Without an editor the prompt falls back to `multiline`. Invalid
    /// values returned by `validate` reopen the editor with the rejected
    /// content.
    pub fn editor(&mut self, message: &str, options: &EditorOptions) -> PromptResult<String> {
        let command = [
            options.command.clone(),
            std::env::var("VISUAL").ok(),
            std::env::var("EDITOR").ok(),
        ]
        .into_iter()
        .flatten()
        .find(|value| !value.trim().is_empty());

        let Some(command) = command else {
            let fallback = MultilineOptions {
                end: options.end.clone(),
                default: options.default.clone(),
            };
            return self.multiline(message, &fallback);
        };

        let extension = options.extension.as_deref().unwrap_or(".txt");
        let unique = format!(
            "buicl-editor-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        );
        let directory = std::env::temp_dir().join(unique);
        std::fs::create_dir_all(&directory)?;
        let file = directory.join(format!("buffer{extension}"));
        let mut content = options.default.clone().unwrap_or_default();

        let run = (|| -> PromptResult<String> {
            loop {
                std::fs::write(&file, &content)?;
                let parts = split_command(&command);
                let Some((program, args)) = parts.split_first() else {
                    return Err(PromptError::Other("editor command is empty".to_string()));
                };
                let status = std::process::Command::new(program)
                    .args(args)
                    .arg(&file)
                    .status()
                    .map_err(|e| PromptError::Other(e.to_string()))?;
                if !status.success() {
                    let detail = match status.code() {
                        Some(code) => format!("code {code}"),
                        None => "signal".to_string(),
                    };
                    return Err(PromptError::Other(format!("editor exited with {detail}")));
                }
                let read_back = std::fs::read_to_string(&file)?;
                content = strip_trailing_newline(&read_back);
                let problem = options
                    .validate
                    .as_ref()
                    .and_then(|validate| validate(&content));
                match problem {
                    None => return Ok(content.clone()),
                    Some(problem) => self.write_out(&format!("{problem}\n"))?,
                }
            }
        })();

        let _ = std::fs::remove_dir_all(&directory);
        run
    }
}
