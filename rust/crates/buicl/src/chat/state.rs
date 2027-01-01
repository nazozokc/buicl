//! Pure conversation reducer: item/turn transitions and composer history.

use super::types::{AssistantStatus, ChatItem, ChatState, SystemTone, ToolStatus};

/// Actions that mutate conversation items or the composer buffer.
#[derive(Debug, Clone)]
pub enum ChatAction {
    Submit {
        text: String,
    },
    AssistantStart,
    Delta {
        text: String,
    },
    AssistantFinish {
        status: Option<AssistantStatus>,
    },
    ToolStart {
        call_id: String,
        name: String,
        args_text: Option<String>,
    },
    ToolEnd {
        call_id: String,
        status: ToolStatus,
        result_text: Option<String>,
    },
    System {
        text: String,
        tone: Option<SystemTone>,
    },
    Clear,
    Edit {
        value: String,
        cursor: usize,
    },
    HistoryPrev,
    HistoryNext,
}

/// Create the initial state, optionally preloading input history.
pub fn create_chat_state(history: &[String]) -> ChatState {
    ChatState {
        items: Vec::new(),
        next_id: 1,
        history: history.to_vec(),
        history_index: None,
        saved_draft: String::new(),
        draft: String::new(),
        cursor: 0,
    }
}

/// Append one item, allocating its id.
fn append(state: &ChatState, item: ChatItem) -> ChatState {
    let id = state.next_id;
    let mut next = state.clone();
    next.next_id = id + 1;
    next.items.push(item);
    next
}

/// Apply one action and return the next state.
pub fn reduce_chat(state: ChatState, action: ChatAction) -> ChatState {
    match action {
        ChatAction::Submit { text } => {
            let duplicate = text.is_empty()
                || state.history.last().map(|last| last.as_str()) == Some(text.as_str());
            let history = if duplicate {
                state.history.clone()
            } else {
                let mut history = state.history.clone();
                history.push(text.clone());
                history
            };
            let with_user = append(
                &state,
                ChatItem::User {
                    id: state.next_id,
                    text,
                },
            );
            let mut next = with_user;
            next.history = history;
            next.history_index = None;
            next.saved_draft = String::new();
            next.draft = String::new();
            next.cursor = 0;
            next
        }
        ChatAction::AssistantStart => append(
            &state,
            ChatItem::Assistant {
                id: state.next_id,
                text: String::new(),
                status: AssistantStatus::Streaming,
            },
        ),
        ChatAction::Delta { text } => {
            let mut found: Option<usize> = None;
            for (index, item) in state.items.iter().enumerate() {
                if let ChatItem::Assistant {
                    status: AssistantStatus::Streaming,
                    ..
                } = item
                {
                    found = Some(index);
                    break;
                }
            }
            match found {
                Some(index) => {
                    let mut next = state.clone();
                    if let ChatItem::Assistant {
                        text: item_text, ..
                    } = &mut next.items[index]
                    {
                        item_text.push_str(&text);
                    }
                    next
                }
                None => state,
            }
        }
        ChatAction::AssistantFinish { status } => {
            let status = status.unwrap_or(AssistantStatus::Done);
            let mut found: Option<usize> = None;
            for (index, item) in state.items.iter().enumerate() {
                if let ChatItem::Assistant {
                    status: AssistantStatus::Streaming,
                    ..
                } = item
                {
                    found = Some(index);
                    break;
                }
            }
            match found {
                Some(index) => {
                    let mut next = state.clone();
                    if let ChatItem::Assistant { status: st, .. } = &mut next.items[index] {
                        *st = status;
                    }
                    next
                }
                None => state,
            }
        }
        ChatAction::ToolStart {
            call_id,
            name,
            args_text,
        } => append(
            &state,
            ChatItem::Tool {
                id: state.next_id,
                call_id,
                name,
                args_text,
                status: ToolStatus::Running,
                result_text: None,
            },
        ),
        ChatAction::ToolEnd {
            call_id,
            status,
            result_text,
        } => {
            let mut next = state.clone();
            for index in 0..next.items.len() {
                let matches_call = match &next.items[index] {
                    ChatItem::Tool {
                        call_id: item_call_id,
                        ..
                    } => *item_call_id == call_id,
                    _ => false,
                };
                if matches_call {
                    if let ChatItem::Tool {
                        status: st,
                        result_text: rt,
                        ..
                    } = &mut next.items[index]
                    {
                        *st = status;
                        if let Some(text) = result_text {
                            *rt = Some(text);
                        }
                    }
                    break;
                }
            }
            next
        }
        ChatAction::System { text, tone } => append(
            &state,
            ChatItem::System {
                id: state.next_id,
                text,
                tone: tone.unwrap_or(SystemTone::Info),
            },
        ),
        ChatAction::Clear => {
            let mut next = state.clone();
            next.items = Vec::new();
            next.history_index = None;
            next.saved_draft = String::new();
            next.draft = String::new();
            next.cursor = 0;
            next
        }
        ChatAction::Edit { value, cursor } => {
            let mut next = state.clone();
            next.draft = value;
            next.cursor = cursor;
            next.history_index = None;
            next
        }
        ChatAction::HistoryPrev => {
            if state.history.is_empty() {
                return state;
            }
            match state.history_index {
                None => {
                    let index = state.history.len() - 1;
                    let draft = state.history.get(index).cloned().unwrap_or_default();
                    let mut next = state.clone();
                    next.saved_draft = state.draft.clone();
                    next.history_index = Some(index);
                    next.draft = draft.clone();
                    next.cursor = draft.len();
                    next
                }
                Some(0) => state,
                Some(previous) => {
                    let index = previous - 1;
                    let draft = state.history.get(index).cloned().unwrap_or_default();
                    let mut next = state.clone();
                    next.history_index = Some(index);
                    next.draft = draft.clone();
                    next.cursor = draft.len();
                    next
                }
            }
        }
        ChatAction::HistoryNext => {
            if state.history_index.is_none() {
                return state;
            }
            if state.history_index.unwrap() >= state.history.len() - 1 {
                let mut next = state.clone();
                next.history_index = None;
                next.draft = state.saved_draft.clone();
                next.cursor = state.saved_draft.len();
                return next;
            }
            let index = state.history_index.unwrap() + 1;
            let draft = state.history.get(index).cloned().unwrap_or_default();
            let mut next = state.clone();
            next.history_index = Some(index);
            next.draft = draft.clone();
            next.cursor = draft.len();
            next
        }
    }
}
