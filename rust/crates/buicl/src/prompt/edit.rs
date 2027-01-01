//! Grapheme-aware editor state and key application for single/multi-line input.

use super::key::{ControlKey, Key};
// --------------------------------------------------------------- editing

/// Text plus a byte cursor that always sits on a grapheme boundary.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EditState {
    pub value: String,
    pub cursor: usize,
}

fn grapheme_boundaries(value: &str) -> Vec<usize> {
    let mut offsets = vec![0usize];
    let mut at = 0usize;
    for cluster in crate::width::grapheme_clusters(value) {
        at += cluster.len();
        offsets.push(at);
    }
    offsets
}

fn previous_boundary(value: &str, cursor: usize) -> usize {
    let mut at = 0;
    for offset in grapheme_boundaries(value) {
        if offset >= cursor {
            break;
        }
        at = offset;
    }
    at
}

fn next_boundary(value: &str, cursor: usize) -> usize {
    for offset in grapheme_boundaries(value) {
        if offset > cursor {
            return offset;
        }
    }
    cursor
}

/// Start of the word before `cursor`, skipping trailing whitespace first.
/// Mirrors the TypeScript `wordStart`: walk back over whitespace, then back
/// over the word, stopping at either boundary.
fn word_start(value: &str, cursor: usize) -> usize {
    let mut at = cursor.min(value.len());
    while at > 0 && !value.is_char_boundary(at) {
        at -= 1;
    }
    while at > 0 {
        let Some(ch) = value[..at].chars().next_back() else {
            break;
        };
        if !ch.is_whitespace() {
            break;
        }
        at -= ch.len_utf8();
    }
    while at > 0 {
        let Some(ch) = value[..at].chars().next_back() else {
            break;
        };
        if ch.is_whitespace() {
            break;
        }
        at -= ch.len_utf8();
    }
    at
}

/// Edit state with the cursor at the end of `value`.
pub fn start_edit(value: &str) -> EditState {
    EditState {
        value: value.to_string(),
        cursor: value.len(),
    }
}

/// Apply one keypress to `state`; keys the editor does not handle leave it unchanged.
pub fn apply_edit(state: &EditState, key: &Key) -> EditState {
    let value = &state.value;
    let cursor = state.cursor.min(value.len());
    let before = &value[..cursor];
    let after = &value[cursor..];
    match key {
        Key::Char(ch) => EditState {
            value: format!("{before}{ch}{after}"),
            cursor: cursor + ch.len_utf8(),
        },
        Key::Space => EditState {
            value: format!("{before} {after}"),
            cursor: cursor + 1,
        },
        Key::Backspace => {
            let at = previous_boundary(value, cursor);
            if at == cursor {
                state.clone()
            } else {
                EditState {
                    value: format!("{}{after}", &value[..at]),
                    cursor: at,
                }
            }
        }
        Key::Delete => {
            let at = next_boundary(value, cursor);
            if at == cursor {
                state.clone()
            } else {
                EditState {
                    value: format!("{before}{}", &value[at..]),
                    cursor,
                }
            }
        }
        Key::Left => {
            let at = previous_boundary(value, cursor);
            if at == cursor {
                state.clone()
            } else {
                EditState {
                    value: value.clone(),
                    cursor: at,
                }
            }
        }
        Key::Right => {
            let at = next_boundary(value, cursor);
            if at == cursor {
                state.clone()
            } else {
                EditState {
                    value: value.clone(),
                    cursor: at,
                }
            }
        }
        Key::Home => {
            if cursor == 0 {
                state.clone()
            } else {
                EditState {
                    value: value.clone(),
                    cursor: 0,
                }
            }
        }
        Key::End => {
            if cursor == value.len() {
                state.clone()
            } else {
                EditState {
                    value: value.clone(),
                    cursor: value.len(),
                }
            }
        }
        Key::Control(ControlKey::A) => EditState {
            value: value.clone(),
            cursor: 0,
        },
        Key::Control(ControlKey::E) => EditState {
            value: value.clone(),
            cursor: value.len(),
        },
        Key::Control(ControlKey::U) => EditState {
            value: after.to_string(),
            cursor: 0,
        },
        Key::Control(ControlKey::K) => EditState {
            value: before.to_string(),
            cursor,
        },
        Key::Control(ControlKey::W) => {
            let at = word_start(value, cursor);
            EditState {
                value: format!("{}{after}", &value[..at]),
                cursor: at,
            }
        }
        _ => state.clone(),
    }
}

/// `value` with a cursor marker at `cursor`, for redrawn list prompts.
pub fn render_edit(state: &EditState) -> String {
    let cursor = state.cursor.min(state.value.len());
    format!("{}▏{}", &state.value[..cursor], &state.value[cursor..])
}
