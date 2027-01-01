//! Chat vocabulary: transcript items, conversation state and status enums.
//!
//! Plain data shared by the reducer, renderers, composer and the public API.

/// Status of an assistant message while it streams.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AssistantStatus {
    Streaming,
    Done,
    Error,
}

/// Outcome of a tool invocation.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ToolStatus {
    Running,
    Done,
    Error,
}

/// Tone of a system notice.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SystemTone {
    Info,
    Error,
}

/// One finalized or in-flight entry in the transcript.
#[derive(Debug, Clone)]
pub enum ChatItem {
    User {
        id: usize,
        text: String,
    },
    Assistant {
        id: usize,
        text: String,
        status: AssistantStatus,
    },
    Tool {
        id: usize,
        call_id: String,
        name: String,
        args_text: Option<String>,
        status: ToolStatus,
        result_text: Option<String>,
    },
    System {
        id: usize,
        text: String,
        tone: SystemTone,
    },
}

impl ChatItem {
    pub fn id(&self) -> usize {
        match self {
            ChatItem::User { id, .. }
            | ChatItem::Assistant { id, .. }
            | ChatItem::Tool { id, .. }
            | ChatItem::System { id, .. } => *id,
        }
    }
}

/// Mutable-by-reducer conversation state.
#[derive(Debug, Clone)]
pub struct ChatState {
    pub items: Vec<ChatItem>,
    /// Monotonic id source for items.
    pub next_id: usize,
    /// Submitted inputs, oldest first; drives arrow-up history.
    pub history: Vec<String>,
    /// Index into `history` while navigating, or None when editing.
    pub history_index: Option<usize>,
    /// Draft preserved while the user walks history.
    pub saved_draft: String,
    /// Current composer buffer.
    pub draft: String,
    /// Code-unit cursor inside `draft`.
    pub cursor: usize,
}

impl ChatState {
    pub fn new() -> Self {
        Self {
            items: Vec::new(),
            next_id: 1,
            history: Vec::new(),
            history_index: None,
            saved_draft: String::new(),
            draft: String::new(),
            cursor: 0,
        }
    }
}

impl Default for ChatState {
    fn default() -> Self {
        Self::new()
    }
}
