//! Terminal width arithmetic.
//!
//! `String.length` in JavaScript counts UTF-16 units, so padding misaligns
//! every column that contains Japanese text, combining marks or emoji. Help
//! output is a table, so the width has to be measured in cells instead.
//!
//! Grapheme segmentation is a self-contained subset of UAX #29 covering the
//! cases the TS implementation exercises through `Intl.Segmenter`: combining
//! marks, ZWJ emoji sequences, regional-indicator flags, skin tones, Hangul
//! jamo and variation selectors. The wide-character table is ported verbatim.

/// Remove ANSI escape sequences.
pub fn strip_ansi(text: &str) -> String {
    if !text.contains('\u{1b}') {
        return text.to_string();
    }
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(ch) = chars.next() {
        if ch != '\u{1b}' {
            out.push(ch);
            continue;
        }
        match chars.next() {
            Some('[') => {
                // CSI: parameter/intermediate bytes until a final byte 0x40-0x7e.
                for c in chars.by_ref() {
                    if ('\u{40}'..='\u{7e}').contains(&c) {
                        break;
                    }
                }
            }
            Some(']') => {
                // OSC: until BEL or ST (ESC \).
                let mut prev_esc = false;
                for c in chars.by_ref() {
                    if c == '\u{7}' {
                        break;
                    }
                    if prev_esc && c == '\\' {
                        break;
                    }
                    prev_esc = c == '\u{1b}';
                }
            }
            Some(_) => {
                // Two-character escape sequence: consumed whole.
            }
            None => out.push('\u{1b}'),
        }
    }
    out
}

/// East Asian Wide and Fullwidth ranges, plus the pictographs terminals draw
/// two cells wide. Deliberately a table rather than a dependency.
/// Ported verbatim from the TypeScript implementation.
const WIDE: &[(u32, u32)] = &[
    (0x1100, 0x115f),
    (0x231a, 0x231b),
    (0x23e9, 0x23ec),
    (0x23f0, 0x23f0),
    (0x23f3, 0x23f3),
    (0x25fd, 0x25fe),
    (0x2614, 0x2615),
    (0x2648, 0x2653),
    (0x267f, 0x267f),
    (0x2693, 0x2693),
    (0x26a1, 0x26a1),
    (0x26aa, 0x26ab),
    (0x26bd, 0x26be),
    (0x26c4, 0x26c5),
    (0x26ce, 0x26ce),
    (0x26d4, 0x26d4),
    (0x26ea, 0x26ea),
    (0x26f2, 0x26f3),
    (0x26f5, 0x26f5),
    (0x26fa, 0x26fa),
    (0x26fd, 0x26fd),
    (0x2705, 0x2705),
    (0x270a, 0x270b),
    (0x2728, 0x2728),
    (0x274c, 0x274c),
    (0x274e, 0x274e),
    (0x2753, 0x2755),
    (0x2757, 0x2757),
    (0x2795, 0x2797),
    (0x27b0, 0x27b0),
    (0x27bf, 0x27bf),
    (0x2b1b, 0x2b1c),
    (0x2b50, 0x2b50),
    (0x2b55, 0x2b55),
    (0x2e80, 0x303e),
    (0x3041, 0x33ff),
    (0x3400, 0x4dbf),
    (0x4e00, 0x9fff),
    (0xa000, 0xa4cf),
    (0xa960, 0xa97f),
    (0xac00, 0xd7a3),
    (0xf900, 0xfaff),
    (0xfe10, 0xfe19),
    (0xfe30, 0xfe6f),
    (0xff00, 0xff60),
    (0xffe0, 0xffe6),
    (0x1f004, 0x1f004),
    (0x1f0cf, 0x1f0cf),
    (0x1f18e, 0x1f18e),
    (0x1f191, 0x1f19a),
    (0x1f1e6, 0x1f1ff),
    (0x1f200, 0x1f2ff),
    (0x1f300, 0x1f64f),
    (0x1f680, 0x1f6ff),
    (0x1f7e0, 0x1f7eb),
    (0x1f900, 0x1f9ff),
    (0x1fa70, 0x1faff),
    (0x20000, 0x3fffd),
];

fn in_ranges(cp: u32, ranges: &[(u32, u32)]) -> bool {
    ranges
        .binary_search_by(|&(lo, hi)| {
            if cp < lo {
                std::cmp::Ordering::Greater
            } else if cp > hi {
                std::cmp::Ordering::Less
            } else {
                std::cmp::Ordering::Equal
            }
        })
        .is_ok()
}

/// Combining marks and zero-width formatting characters: they occupy no cell of
/// their own. The mark ranges cover the common Mn/Me blocks; the explicit
/// zero-width list matches the TS tables.
const ZERO_WIDTH_RANGES: &[(u32, u32)] = &[
    (0x0300, 0x036f),
    (0x0483, 0x0489),
    (0x0591, 0x05bd),
    (0x05bf, 0x05bf),
    (0x05c1, 0x05c2),
    (0x05c4, 0x05c7),
    (0x0610, 0x061a),
    (0x061c, 0x061c),
    (0x064b, 0x065f),
    (0x0670, 0x0670),
    (0x06d6, 0x06dc),
    (0x06df, 0x06e4),
    (0x06e7, 0x06e8),
    (0x06ea, 0x06ed),
    (0x0711, 0x0711),
    (0x0730, 0x074a),
    (0x07a6, 0x07b0),
    (0x07eb, 0x07f3),
    (0x0816, 0x0819),
    (0x081b, 0x0823),
    (0x0825, 0x0827),
    (0x0829, 0x082d),
    (0x0859, 0x085b),
    (0x08d3, 0x0902),
    (0x093a, 0x093a),
    (0x093c, 0x093c),
    (0x0941, 0x0948),
    (0x094d, 0x094d),
    (0x0951, 0x0957),
    (0x0962, 0x0963),
    (0x0981, 0x0981),
    (0x09bc, 0x09bc),
    (0x09c1, 0x09c4),
    (0x09cd, 0x09cd),
    (0x09e2, 0x09e3),
    (0x0a01, 0x0a02),
    (0x0a3c, 0x0a3c),
    (0x0a41, 0x0a42),
    (0x0a47, 0x0a48),
    (0x0a4b, 0x0a4d),
    (0x0a51, 0x0a51),
    (0x0a70, 0x0a71),
    (0x0a75, 0x0a75),
    (0x0a81, 0x0a82),
    (0x0abc, 0x0abc),
    (0x0ac1, 0x0ac5),
    (0x0ac7, 0x0ac8),
    (0x0acd, 0x0acd),
    (0x0ae2, 0x0ae3),
    (0x0b01, 0x0b01),
    (0x0b3c, 0x0b3c),
    (0x0b3f, 0x0b3f),
    (0x0b41, 0x0b44),
    (0x0b4d, 0x0b4d),
    (0x0b56, 0x0b56),
    (0x0b62, 0x0b63),
    (0x0b82, 0x0b82),
    (0x0bc0, 0x0bc0),
    (0x0bcd, 0x0bcd),
    (0x0c3e, 0x0c40),
    (0x0c46, 0x0c48),
    (0x0c4a, 0x0c4d),
    (0x0c55, 0x0c56),
    (0x0c62, 0x0c62),
    (0x0c81, 0x0c81),
    (0x0cbc, 0x0cbc),
    (0x0cbf, 0x0cbf),
    (0x0cc6, 0x0cc6),
    (0x0ccc, 0x0ccd),
    (0x0ce2, 0x0ce3),
    (0x0d41, 0x0d44),
    (0x0d4d, 0x0d4d),
    (0x0d62, 0x0d63),
    (0x0dca, 0x0dca),
    (0x0dd2, 0x0dd4),
    (0x0dd6, 0x0dd6),
    (0x0e31, 0x0e31),
    (0x0e34, 0x0e3a),
    (0x0e47, 0x0e4e),
    (0x0eb1, 0x0eb1),
    (0x0eb4, 0x0eb9),
    (0x0ebb, 0x0ebc),
    (0x0ec8, 0x0ecd),
    (0x0f18, 0x0f19),
    (0x0f35, 0x0f35),
    (0x0f37, 0x0f37),
    (0x0f39, 0x0f39),
    (0x0f71, 0x0f7e),
    (0x0f80, 0x0f84),
    (0x0f86, 0x0f87),
    (0x0f8d, 0x0f97),
    (0x0f99, 0x0fbc),
    (0x0fc6, 0xfc6),
    (0x102d, 0x1030),
    (0x1032, 0x1037),
    (0x1039, 0x103a),
    (0x103d, 0x103e),
    (0x1058, 0x1059),
    (0x105e, 0x1060),
    (0x1071, 0x1074),
    (0x1082, 0x1082),
    (0x1085, 0x1086),
    (0x108d, 0x108d),
    (0x109d, 0x109d),
    (0x1160, 0x11ff),
    (0x135d, 0x135f),
    (0x1712, 0x1714),
    (0x1732, 0x1734),
    (0x1752, 0x1753),
    (0x1772, 0x1773),
    (0x17b4, 0x17b5),
    (0x17b7, 0x17bd),
    (0x17c6, 0x17c6),
    (0x17c9, 0x17d3),
    (0x17dd, 0x17dd),
    (0x180b, 0x180e),
    (0x18a9, 0x18a9),
    (0x1920, 0x1922),
    (0x1927, 0x1928),
    (0x1932, 0x1932),
    (0x1939, 0x193b),
    (0x1a17, 0x1a18),
    (0x1a1b, 0x1a1b),
    (0x1a56, 0x1a56),
    (0x1a58, 0x1a5e),
    (0x1a60, 0x1a60),
    (0x1a62, 0x1a65),
    (0x1a6b, 0x1a72),
    (0x1a80, 0x1a82),
    (0x1a89, 0x1a8b),
    (0x1a8c, 0x1a92),
    (0x1a94, 0x1a99),
    (0x1b00, 0x1b03),
    (0x1b34, 0x1b34),
    (0x1b36, 0x1b3a),
    (0x1b3c, 0x1b3c),
    (0x1b42, 0x1b42),
    (0x1b6b, 0x1b73),
    (0x1b80, 0x1b81),
    (0x1ba2, 0x1ba5),
    (0x1ba8, 0x1ba9),
    (0x1bab, 0x1bad),
    (0x1be6, 0x1be6),
    (0x1be8, 0x1be9),
    (0x1bed, 0x1bed),
    (0x1bef, 0x1bf2),
    (0x1c2c, 0x1c33),
    (0x1c36, 0x1c37),
    (0x1cd0, 0x1cd2),
    (0x1cd4, 0x1ce0),
    (0x1ce2, 0x1ce8),
    (0x1ced, 0x1ced),
    (0x1cf4, 0x1cf4),
    (0x1cf8, 0x1cf9),
    (0x1dc0, 0x1df5),
    (0x1dfc, 0x1dff),
    (0x200b, 0x200f),
    (0x202a, 0x202e),
    (0x2060, 0x2064),
    (0x2066, 0x206f),
    (0x20d0, 0x20f0),
    (0x2cef, 0x2cf1),
    (0x2d7f, 0x2d7f),
    (0x2de0, 0x2dff),
    (0x302a, 0x302f),
    (0x3099, 0x309a),
    (0xa66f, 0xa672),
    (0xa674, 0xa67d),
    (0xa69e, 0xa69f),
    (0xa6f0, 0xa6f1),
    (0xa802, 0xa802),
    (0xa806, 0xa806),
    (0xa80b, 0xa80b),
    (0xa825, 0xa826),
    (0xa8c4, 0xa8c4),
    (0xa8e0, 0xa8f1),
    (0xa926, 0xa92d),
    (0xa947, 0xa951),
    (0xa980, 0xa982),
    (0xa9b3, 0xa9b3),
    (0xa9b6, 0xa9b9),
    (0xa9bc, 0xa9bc),
    (0xa9e5, 0xa9e5),
    (0xa9e7, 0xa9e7),
    (0xaa29, 0xaa2e),
    (0xaa31, 0xaa32),
    (0xaa35, 0xaa36),
    (0xaa43, 0xaa43),
    (0xaa4c, 0xaa4c),
    (0xaa7c, 0xaa7c),
    (0xaab0, 0xaab0),
    (0xaab2, 0xaab4),
    (0xaab7, 0xaab8),
    (0xaabe, 0xaabf),
    (0xaac1, 0xaac1),
    (0xaaec, 0xaaed),
    (0xaaf6, 0xaaf6),
    (0xabe5, 0xabe5),
    (0xabe8, 0xabe8),
    (0xabed, 0xabed),
    (0xfb1e, 0xfb1e),
    (0xfe00, 0xfe0f),
    (0xfe20, 0xfe2f),
    (0xfeff, 0xfeff),
    (0xfff9, 0xfffb),
    (0x101fd, 0x101fd),
    (0x102e0, 0x102e0),
    (0x10376, 0x1037a),
    (0x10a01, 0x10a03),
    (0x10a05, 0x10a06),
    (0x10a0c, 0x10a0f),
    (0x10a38, 0x10a3a),
    (0x10a3f, 0x10a3f),
    (0x10ae5, 0x10ae6),
    (0xd7b0, 0xd7ff),
    (0xe0020, 0xe007f),
    (0xe0100, 0xe01ef),
];

fn is_zero_width(ch: char) -> bool {
    let cp = ch as u32;
    cp == 0x200d
        || is_skin_tone(cp)
        || (0x1160..=0x11ff).contains(&cp)
        || (0xd7b0..=0xd7ff).contains(&cp)
        || in_ranges(cp, ZERO_WIDTH_RANGES)
}

fn is_wide(cp: u32) -> bool {
    in_ranges(cp, WIDE)
}

fn is_regional_indicator(cp: u32) -> bool {
    (0x1f1e6..=0x1f1ff).contains(&cp)
}

fn is_skin_tone(cp: u32) -> bool {
    (0x1f3fb..=0x1f3ff).contains(&cp)
}

fn is_emoji_base(cp: u32) -> bool {
    (0x1f000..=0x1faff).contains(&cp)
}

/// Whether `ch` continues the current grapheme cluster (UAX #29 subset):
/// combining/zero-width marks, variation selectors, emoji modifiers, ZWJ
/// sequences, Hangul jamo medial/final, and pairs of regional indicators.
fn continues_cluster(prev: char, ch: char, cluster_has_ri: bool, ri_count: usize) -> bool {
    let cp = ch as u32;
    if ch == '\u{200d}' {
        return true;
    }
    if prev == '\u{200d}' {
        return true;
    }
    if is_zero_width(ch) {
        return true;
    }
    // Hangul: leading jamo followed by vowel/trailing jamo (already zero-width
    // above), vowel jamo followed by trailing jamo handled by zero-width too.
    let p = prev as u32;
    if (0x1100..=0x115f).contains(&p) && (0x1160..=0x11ff).contains(&cp) {
        return true;
    }
    if (0xa960..=0xa97f).contains(&p) && (0xd7b0..=0xd7ff).contains(&cp) {
        return true;
    }
    // Indic conjuncts: virama/halant + consonant. Handled approximately by
    // treating linkers (common viramas) as attaching and the next char too.
    if is_virama(prev) {
        return true;
    }
    if cluster_has_ri && is_regional_indicator(cp) && ri_count % 2 == 1 {
        return true;
    }
    false
}

fn is_virama(ch: char) -> bool {
    matches!(
        ch as u32,
        0x094d
            | 0x09cd
            | 0x0acd
            | 0x0b4d
            | 0x0bcd
            | 0x0ccd
            | 0x0d4d
            | 0x0dca
            | 0x1039
            | 0x17d1
            | 0x17d3
            | 0x1b8c
            | 0x1c3a
            | 0xa98b
            | 0xa9c0
            | 0xaa32
            | 0x110b9
    )
}

/// Split `text` into grapheme clusters (subset segmentation, see module docs).
pub fn grapheme_clusters(text: &str) -> Vec<&str> {
    let mut clusters = Vec::new();
    let mut start: Option<usize> = None;
    let mut prev: Option<char> = None;
    let mut ri_count = 0usize;
    for (idx, ch) in text.char_indices() {
        let joins = match (start, prev) {
            (Some(_), Some(p)) => {
                let has_ri = ri_count > 0;
                continues_cluster(p, ch, has_ri, ri_count)
            }
            _ => false,
        };
        if !joins {
            if let Some(s) = start {
                clusters.push(&text[s..idx]);
            }
            start = Some(idx);
            ri_count = 0;
        }
        if is_regional_indicator(ch as u32) {
            ri_count += 1;
        }
        prev = Some(ch);
    }
    if let Some(s) = start {
        clusters.push(&text[s..]);
    }
    clusters
}

/// Width of one grapheme cluster, in cells.
///
/// Emoji are measured per cluster rather than per code point: a family joined
/// by zero-width joiners and a regional-indicator flag are each one two-cell
/// glyph, not the sum of their parts.
fn cluster_width(cluster: &str) -> usize {
    let mut visible: Vec<u32> = Vec::new();
    for ch in cluster.chars() {
        let cp = ch as u32;
        if ch == '\u{200d}' || is_skin_tone(cp) {
            continue;
        }
        if is_zero_width(ch) {
            continue;
        }
        visible.push(cp);
    }

    if visible.is_empty() {
        return 0;
    }

    let first = visible[0];
    if is_regional_indicator(first) {
        return 2;
    }

    if cluster.contains('\u{200d}') {
        if cluster.contains('\u{fe0f}') || visible.iter().any(|&cp| is_emoji_base(cp)) {
            return 2;
        }
        return if is_wide(first) { 2 } else { 1 };
    }
    if cluster.contains('\u{fe0f}') {
        return 2;
    }

    visible
        .iter()
        .map(|&cp| if is_wide(cp) { 2 } else { 1 })
        .sum()
}

fn is_ascii_printable(text: &str) -> bool {
    text.bytes().all(|b| (0x20..=0x7e).contains(&b))
}

/// Width of a string in terminal cells.
///
/// Escape sequences, combining marks, zero-width joiners and variation
/// selectors contribute nothing; wide characters and emoji contribute two.
#[must_use]
pub fn display_width(text: &str) -> usize {
    let plain = strip_ansi(text);
    if is_ascii_printable(&plain) {
        return plain.len();
    }
    grapheme_clusters(&plain)
        .iter()
        .map(|c| cluster_width(c))
        .sum()
}

/// Pad to a cell width, never truncating.
#[must_use]
pub fn pad_end(text: &str, width: usize) -> String {
    let missing = width.saturating_sub(display_width(text));
    let mut out = String::with_capacity(text.len() + missing);
    out.push_str(text);
    out.extend(std::iter::repeat(' ').take(missing));
    out
}

/// Wrap text to a cell width.
///
/// Breaks at spaces when possible and between graphemes otherwise, so Japanese
/// text without spaces still wraps. Existing newlines are preserved. Lines come
/// back without indentation; the caller adds any hanging indent.
pub fn wrap_text(text: &str, width: usize) -> Vec<String> {
    if width < 1 {
        return text.split('\n').map(ToString::to_string).collect();
    }

    let mut lines: Vec<String> = Vec::new();

    for paragraph in text.split('\n') {
        let plain = is_ascii_printable(paragraph);
        let segments: Vec<String> = if plain {
            paragraph.chars().map(|c| c.to_string()).collect()
        } else {
            grapheme_clusters(paragraph)
                .iter()
                .map(|s| (*s).to_string())
                .collect()
        };

        let mut line = String::new();
        let mut line_width = 0usize;
        let mut last_space: Option<usize> = None; // byte index into `line`

        for segment in &segments {
            let segment_width = if plain { 1 } else { cluster_width(segment) };

            if !line.is_empty() && line_width + segment_width > width {
                if let Some(space_idx) = last_space.filter(|&i| i > 0) {
                    let rest = line[space_idx + 1..].to_string();
                    lines.push(line[..space_idx].to_string());
                    line_width = display_width(&rest);
                    line = rest;
                    last_space = line.rfind(' ');
                } else {
                    lines.push(std::mem::take(&mut line));
                    line_width = 0;
                    last_space = None;
                }
            }

            if segment == " " {
                last_space = Some(line.len());
            }
            line.push_str(segment);
            line_width += segment_width;
        }

        lines.push(line);
    }

    lines
}
