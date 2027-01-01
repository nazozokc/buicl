//! Key-to-event mapping for the multi-line composer.
//!
//! The grapheme-aware editor and key decoder come from `crate::prompt`; this
//! module only decides what each key means for a chat draft.

use super::commands::{match_commands, SlashCommand};
use super::state::ChatAction;
use super::types::ChatState;

/// Result of feeding one key to the composer.
pub enum ComposerEvent {
    Submit { text: String },
    Exit,
    Sigint,
    Action { action: ChatAction },
    Noop,
}

struct LineRange {
    start: usize,
    end: usize,
}

fn line_ranges(value: &str) -> Vec<LineRange> {
    let mut ranges = Vec::new();
    let mut start = 0usize;
    for part in value.split('\n') {
        ranges.push(LineRange {
            start,
            end: start + part.len(),
        });
        start += part.len() + 1;
    }
    ranges
}

fn current_line_index(value: &str, cursor: usize) -> (Vec<LineRange>, usize) {
    let ranges = line_ranges(value);
    let index = ranges
        .iter()
        .position(|range| cursor >= range.start && cursor <= range.end)
        .unwrap_or(ranges.len().saturating_sub(1));
    (ranges, index)
}

fn move_vertical(value: &str, cursor: usize, direction: isize) -> usize {
    let (ranges, index) = current_line_index(value, cursor);
    let from = match ranges.get(index) {
        Some(range) => range,
        None => return cursor,
    };
    let target = match ranges.get((index as isize + direction) as usize) {
        Some(range) => range,
        None => return cursor,
    };
    let column = cursor - from.start;
    target.start + column.min(target.end - target.start)
}

fn edit_action(value: String, cursor: usize) -> ComposerEvent {
    ComposerEvent::Action {
        action: ChatAction::Edit { value, cursor },
    }
}

fn via_editor(state: &ChatState, key: &crate::prompt::Key) -> ComposerEvent {
    let edit = crate::prompt::apply_edit(
        &crate::prompt::EditState {
            value: state.draft.clone(),
            cursor: state.cursor,
        },
        key,
    );
    if edit.value == state.draft && edit.cursor == state.cursor {
        ComposerEvent::Noop
    } else {
        edit_action(edit.value, edit.cursor)
    }
}

/// Map one keypress to a composer event.
pub fn composer_key(
    state: &ChatState,
    key: &crate::prompt::Key,
    commands: &[SlashCommand],
) -> ComposerEvent {
    match key {
        crate::prompt::Key::Enter => {
            if state.draft.trim().is_empty() {
                return ComposerEvent::Noop;
            }
            ComposerEvent::Submit {
                text: state.draft.clone(),
            }
        }
        crate::prompt::Key::Newline => {
            let edit = crate::prompt::apply_edit(
                &crate::prompt::EditState {
                    value: state.draft.clone(),
                    cursor: state.cursor,
                },
                &crate::prompt::Key::Char('\n'),
            );
            edit_action(edit.value, edit.cursor)
        }
        crate::prompt::Key::Tab => {
            let matched = match_commands(&state.draft, commands).first().cloned();
            if matched.is_none() {
                return ComposerEvent::Noop;
            }
            let name = matched.unwrap().name;
            let value = format!("/{} ", name);
            let cursor = value.len();
            edit_action(value, cursor)
        }
        crate::prompt::Key::Cancel => ComposerEvent::Sigint,
        crate::prompt::Key::Control(crate::prompt::ControlKey::D) => {
            if state.draft.is_empty() {
                return ComposerEvent::Exit;
            }
            via_editor(state, key)
        }
        crate::prompt::Key::Up => {
            let (_ranges, index) = current_line_index(&state.draft, state.cursor);
            if index == 0 {
                return ComposerEvent::Action {
                    action: ChatAction::HistoryPrev,
                };
            }
            edit_action(
                state.draft.clone(),
                move_vertical(&state.draft, state.cursor, -1),
            )
        }
        crate::prompt::Key::Down => {
            let (ranges, index) = current_line_index(&state.draft, state.cursor);
            if index >= ranges.len() - 1 {
                return ComposerEvent::Action {
                    action: ChatAction::HistoryNext,
                };
            }
            edit_action(
                state.draft.clone(),
                move_vertical(&state.draft, state.cursor, 1),
            )
        }
        other => via_editor(state, other),
    }
}
