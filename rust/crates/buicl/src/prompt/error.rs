//! Prompt cancellation/error types and the shared [`PromptResult`].

use std::fmt;
use std::io;
// --------------------------------------------------------------- errors

/// Raised when input ends or the user interrupts a prompt.
#[derive(Debug, Clone)]
pub struct PromptCancelledError {
    message: String,
}

impl PromptCancelledError {
    pub fn new() -> Self {
        PromptCancelledError {
            message: "prompt cancelled".to_string(),
        }
    }

    pub fn with_message(message: impl Into<String>) -> Self {
        PromptCancelledError {
            message: message.into(),
        }
    }
}

impl Default for PromptCancelledError {
    fn default() -> Self {
        PromptCancelledError::new()
    }
}

impl fmt::Display for PromptCancelledError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for PromptCancelledError {}

/// Any prompt failure: cancellation, invalid arguments, or IO/editor errors.
#[derive(Debug, Clone)]
pub enum PromptError {
    Cancelled(PromptCancelledError),
    /// Invalid prompt configuration (the TS `RangeError` cases).
    InvalidArgument(String),
    Other(String),
}

impl PromptError {
    pub fn invalid(message: impl Into<String>) -> Self {
        PromptError::InvalidArgument(message.into())
    }
}

impl fmt::Display for PromptError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            PromptError::Cancelled(e) => write!(f, "{e}"),
            PromptError::InvalidArgument(m) => f.write_str(m),
            PromptError::Other(m) => f.write_str(m),
        }
    }
}

impl std::error::Error for PromptError {}

impl From<PromptCancelledError> for PromptError {
    fn from(e: PromptCancelledError) -> Self {
        PromptError::Cancelled(e)
    }
}

impl From<io::Error> for PromptError {
    fn from(e: io::Error) -> Self {
        PromptError::Other(e.to_string())
    }
}

pub type PromptResult<T> = Result<T, PromptError>;
