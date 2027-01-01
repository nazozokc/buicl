//! Key event vocabulary and the incremental escape-sequence parser.
// --------------------------------------------------------------- keys

/// A control key that editors and list prompts bind to an action.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ControlKey {
    A,
    E,
    U,
    W,
    K,
    D,
}

/// One keypress, with escape sequences already decoded.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Key {
    Up,
    Down,
    Left,
    Right,
    Home,
    End,
    PageUp,
    PageDown,
    Delete,
    Escape,
    Enter,
    Newline,
    Space,
    Tab,
    Backspace,
    Cancel,
    Control(ControlKey),
    Char(char),
}

fn sequence_key(code: char, params: &str) -> Option<Key> {
    Some(match code {
        'A' => Key::Up,
        'B' => Key::Down,
        'C' => Key::Right,
        'D' => Key::Left,
        'H' => Key::Home,
        'F' => Key::End,
        'Z' => Key::Tab,
        '~' => {
            let first = params.split(';').next().unwrap_or("");
            match first {
                "1" | "7" => Key::Home,
                "4" | "8" => Key::End,
                "3" => Key::Delete,
                "5" => Key::PageUp,
                "6" => Key::PageDown,
                _ => return None,
            }
        }
        _ => return None,
    })
}

/// Split complete keys off a buffer, keeping an incomplete escape sequence
/// for the next chunk. A trailing ESC stays pending (it may be a split CSI).
pub fn parse_keys(buffer: &str) -> (Vec<Key>, String) {
    let mut keys = Vec::new();
    let mut index = 0usize; // byte index

    while index < buffer.len() {
        let rest = &buffer[index..];

        if let Some(after) = rest.strip_prefix("\u{1b}[") {
            // CSI: ESC [ parameters final [A-Za-z~]
            let mut end = None;
            for (i, ch) in after.char_indices() {
                let is_final = ch.is_ascii_alphabetic() || ch == '~';
                let is_param = matches!(ch, '0'..='9' | ';' | ':' | '<' | '=' | '>' | '?');
                if is_final {
                    end = Some(i + ch.len_utf8());
                    break;
                }
                if !is_param {
                    break;
                }
            }
            let Some(consumed) = end else { break };
            let params = &after[..consumed - 1];
            let code = after[consumed - 1..].chars().next().unwrap_or('\0');
            if let Some(key) = sequence_key(code, params) {
                keys.push(key);
            }
            index += 2 + consumed;
            continue;
        }

        if let Some(after) = rest.strip_prefix("\u{1b}O") {
            let Some(code) = after.chars().next().filter(|c| c.is_ascii_alphabetic()) else {
                break;
            };
            if let Some(key) = sequence_key(code, "") {
                keys.push(key);
            }
            index += 2 + code.len_utf8();
            continue;
        }

        let Some(character) = rest.chars().next() else {
            break;
        };
        if character == '\u{1b}' && rest.chars().count() == 1 {
            break;
        }
        index += character.len_utf8();
        // As an Alt prefix the ESC is dropped and the next character is read
        // normally.
        if character == '\u{1b}' {
            continue;
        }

        let control = match character {
            '\u{1}' => Some(ControlKey::A),
            '\u{4}' => Some(ControlKey::D),
            '\u{5}' => Some(ControlKey::E),
            '\u{b}' => Some(ControlKey::K),
            '\u{15}' => Some(ControlKey::U),
            '\u{17}' => Some(ControlKey::W),
            _ => None,
        };
        if character == '\u{3}' {
            keys.push(Key::Cancel);
        } else if let Some(control) = control {
            keys.push(Key::Control(control));
        } else if character == '\r' {
            keys.push(Key::Enter);
        } else if character == '\n' {
            keys.push(Key::Newline);
        } else if character == ' ' {
            keys.push(Key::Space);
        } else if character == '\t' {
            keys.push(Key::Tab);
        } else if character == '\u{7f}' || character == '\u{8}' {
            keys.push(Key::Backspace);
        } else if (character as u32) >= 0x20 {
            keys.push(Key::Char(character));
        }
    }

    (keys, buffer[index..].to_string())
}

/// A key that aborts the prompt.
pub fn is_cancel(key: &Key) -> bool {
    matches!(key, Key::Cancel | Key::Escape) || matches!(key, Key::Control(ControlKey::D))
}
