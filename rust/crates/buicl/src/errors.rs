//! Error types a CLI author can raise, plus the exit code each one implies.

use std::fmt;

use crate::messages::Messages;

/// The invocation was wrong: bad flag, missing value, unknown command. Exit 2.
#[derive(Debug, Clone)]
pub struct UsageError {
    message: String,
    /// A usage line or hint printed under the message.
    pub hint: Option<String>,
}

impl UsageError {
    pub fn new(message: impl Into<String>) -> Self {
        Self {
            message: message.into(),
            hint: None,
        }
    }

    pub fn with_hint(message: impl Into<String>, hint: impl Into<String>) -> Self {
        Self {
            message: message.into(),
            hint: Some(hint.into()),
        }
    }

    pub fn message(&self) -> &str {
        &self.message
    }
}

impl fmt::Display for UsageError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for UsageError {}

/// An option that does not exist in the resolved command. Exit 2.
#[derive(Debug, Clone)]
pub struct UnknownOptionError {
    pub option: String,
    message: String,
}

impl UnknownOptionError {
    pub fn new(option: impl Into<String>, suggestion: Option<&str>, messages: &Messages) -> Self {
        let option = option.into();
        let message = messages.unknown_option_text(&option, suggestion);
        Self { option, message }
    }

    pub fn message(&self) -> &str {
        &self.message
    }

    pub fn into_usage(self) -> UsageError {
        UsageError::new(self.message)
    }
}

impl fmt::Display for UnknownOptionError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for UnknownOptionError {}

/// A command name that does not exist at the resolved level. Exit 2.
#[derive(Debug, Clone)]
pub struct UnknownCommandError {
    pub command: String,
    message: String,
}

impl UnknownCommandError {
    pub fn new(command: impl Into<String>, suggestion: Option<&str>, messages: &Messages) -> Self {
        let command = command.into();
        let message = messages.unknown_command_text(&command, suggestion);
        Self { command, message }
    }

    pub fn message(&self) -> &str {
        &self.message
    }

    pub fn into_usage(self) -> UsageError {
        UsageError::new(self.message)
    }
}

impl fmt::Display for UnknownCommandError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for UnknownCommandError {}

/// A value that failed its spec's validation. Exit 2.
#[derive(Debug, Clone)]
pub struct InvalidValueError {
    message: String,
}

impl InvalidValueError {
    pub fn new(message: impl Into<String>) -> Self {
        Self {
            message: message.into(),
        }
    }

    pub fn message(&self) -> &str {
        &self.message
    }

    pub fn into_usage(self) -> UsageError {
        UsageError::new(self.message)
    }
}

impl fmt::Display for InvalidValueError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for InvalidValueError {}

/// The exit code an error maps to.
pub fn exit_code_of(error: &(dyn std::error::Error + 'static)) -> i32 {
    if error.is::<UsageError>()
        || error.is::<UnknownOptionError>()
        || error.is::<UnknownCommandError>()
        || error.is::<InvalidValueError>()
    {
        2
    } else {
        1
    }
}
