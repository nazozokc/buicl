//! Glyphs, labels and layout limits for the conversation renderer.

/// Default glyphs, labels and limits for the conversation renderer.
#[derive(Debug, Clone)]
pub struct ChatTheme {
    pub user_glyph: String,
    pub prompt_glyph: String,
    pub tool_glyph: String,
    pub ok_glyph: String,
    pub error_glyph: String,
    pub notice_glyph: String,
    pub bullet: String,
    pub code_bar: String,
    pub quote_bar: String,
    pub cursor_glyph: String,
    pub frames: Vec<String>,
    pub indent: usize,
    pub tool_result_lines: usize,
    pub live_lines: usize,
}

pub fn default_theme() -> ChatTheme {
    ChatTheme {
        user_glyph: "❯".to_string(),
        prompt_glyph: "❯".to_string(),
        tool_glyph: "⚙".to_string(),
        ok_glyph: "✔".to_string(),
        error_glyph: "✖".to_string(),
        notice_glyph: "⚠".to_string(),
        bullet: "•".to_string(),
        code_bar: "│".to_string(),
        quote_bar: "│".to_string(),
        cursor_glyph: "▏".to_string(),
        frames: vec![
            "⠋".to_string(),
            "⠙".to_string(),
            "⠹".to_string(),
            "⠸".to_string(),
            "⠼".to_string(),
            "⠴".to_string(),
            "⠦".to_string(),
            "⠧".to_string(),
            "⠇".to_string(),
            "⠏".to_string(),
        ],
        indent: 2,
        tool_result_lines: 6,
        live_lines: 12,
    }
}

/// Merge caller overrides onto the default theme.
pub fn resolve_theme(overrides: Option<&ChatTheme>) -> ChatTheme {
    match overrides {
        None => default_theme(),
        Some(overrides) => overrides.clone(),
    }
}
