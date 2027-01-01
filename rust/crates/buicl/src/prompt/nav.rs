//! Index math for key-driven lists (select, checkbox, filter and search).

use super::key::{is_cancel, Key};
// --------------------------------------------------------------- navigation

pub(super) fn is_cancel_key(key: &Key) -> bool {
    is_cancel(key)
}

fn move_index(
    index: usize,
    delta: i64,
    count: usize,
    enabled: &dyn Fn(usize) -> bool,
    loop_: bool,
) -> usize {
    let mut at = index as i64;
    for _ in 0..count {
        at += delta;
        if at < 0 {
            if !loop_ {
                return index;
            }
            at = count as i64 - 1;
        } else if at >= count as i64 {
            if !loop_ {
                return index;
            }
            at = 0;
        }
        if enabled(at as usize) {
            return at as usize;
        }
    }
    index
}

pub(super) fn edge_index(count: usize, enabled: &dyn Fn(usize) -> bool, from_end: bool) -> usize {
    if from_end {
        for at in (0..count).rev() {
            if enabled(at) {
                return at;
            }
        }
    } else {
        for at in 0..count {
            if enabled(at) {
                return at;
            }
        }
    }
    0
}

pub(super) fn navigate_index(
    key: &Key,
    index: usize,
    count: usize,
    page: usize,
    enabled: &dyn Fn(usize) -> bool,
    loop_: bool,
) -> Option<usize> {
    Some(match key {
        Key::Up => move_index(index, -1, count, enabled, loop_),
        Key::Down => move_index(index, 1, count, enabled, loop_),
        Key::PageUp => move_index(index, -(page as i64), count, enabled, loop_),
        Key::PageDown => move_index(index, page as i64, count, enabled, loop_),
        Key::Home => edge_index(count, enabled, false),
        Key::End => edge_index(count, enabled, true),
        Key::Char('k') => move_index(index, -1, count, enabled, loop_),
        Key::Char('j') => move_index(index, 1, count, enabled, loop_),
        Key::Char('g') => edge_index(count, enabled, false),
        Key::Char('G') => edge_index(count, enabled, true),
        _ => return None,
    })
}

pub(super) fn window_start(index: usize, total: usize, limit: usize) -> usize {
    let centered = (index as i64 - (limit / 2) as i64).max(0);
    let latest = total.saturating_sub(limit) as i64;
    centered.min(latest).max(0) as usize
}
