//! Pure transcript, tool-card, welcome and composer renderers.
//!
//! Every function returns a string without a trailing newline; the session
//! adds newlines and counts physical lines for cursor-based redraws. Output
//! with a disabled painter contains no ANSI escapes, which is what the
//! TypeScript parity cases compare.

use super::commands::SlashCommand;
use super::markdown::{render_markdown, MarkdownOptions};
use super::theme::{resolve_theme, ChatTheme};
use super::types::{AssistantStatus, ChatItem, SystemTone, ToolStatus};

/// Options shared by pure chat renderers.
#[derive(Default)]
pub struct RenderOptions<'a> {
    pub width: Option<usize>,
    pub painter: Option<&'a crate::style::Painter>,
    pub theme: Option<&'a ChatTheme>,
    pub frame: Option<usize>,
}

fn render_context<'a>(
    options: &'a RenderOptions<'a>,
) -> (usize, crate::style::Painter, ChatTheme, usize) {
    (
        options.width.unwrap_or(80),
        options
            .painter
            .copied()
            .unwrap_or_else(|| crate::style::create_painter(false)),
        resolve_theme(options.theme),
        options.frame.unwrap_or(0),
    )
}

/// Truncate text to at most `max` cells, adding an ellipsis when cut.
pub fn truncate(text: &str, max: usize) -> String {
    if max == 0 {
        return String::new();
    }
    if crate::width::display_width(text) <= max {
        return text.to_string();
    }
    let mut out = String::new();
    let mut used = 0;
    for ch in text.chars() {
        let width = crate::width::display_width(&ch.to_string());
        if used + width + 1 > max {
            break;
        }
        out.push(ch);
        used += width;
    }
    format!("{out}…")
}

/// Keep only the last `max` physical lines of a rendered block.
pub fn tail_lines(text: &str, max: usize) -> String {
    if max == 0 || text.is_empty() {
        return String::new();
    }
    let lines: Vec<&str> = text.split('\n').collect();
    if lines.len() > max {
        lines[lines.len() - max..].join("\n")
    } else {
        text.to_string()
    }
}

fn indent_block(text: &str, spaces: usize) -> String {
    let pad = " ".repeat(spaces);
    text.split('\n')
        .map(|line| {
            if line.is_empty() {
                String::new()
            } else {
                format!("{pad}{line}")
            }
        })
        .collect::<Vec<_>>()
        .join("\n")
}

/// Render one transcript item to a block of lines (no trailing newline).
pub fn render_item(item: &ChatItem, options: &RenderOptions<'_>) -> String {
    let (width, painter, theme, frame) = render_context(options);
    match item {
        ChatItem::User { text, .. } => {
            let glyph_width = crate::width::display_width(&theme.user_glyph) + 1;
            let rows = crate::width::wrap_text(text, width.saturating_sub(glyph_width).max(1));
            rows.iter()
                .enumerate()
                .map(|(at, row)| {
                    if at == 0 {
                        format!("{} {row}", painter.cyan(&theme.user_glyph))
                    } else {
                        format!("{}{row}", " ".repeat(glyph_width))
                    }
                })
                .collect::<Vec<_>>()
                .join("\n")
        }
        ChatItem::Assistant { text, status, .. } => {
            if text.is_empty() {
                return format!("{}{}", " ".repeat(theme.indent), theme.cursor_glyph);
            }
            let streaming = *status == AssistantStatus::Streaming;
            let body_width = width
                .saturating_sub(theme.indent + usize::from(streaming))
                .max(1);
            let body = render_markdown(
                text,
                &MarkdownOptions {
                    width: Some(body_width),
                    painter: Some(&painter),
                    code_bar: Some(theme.code_bar.clone()),
                    quote_bar: Some(theme.quote_bar.clone()),
                    bullet: Some(theme.bullet.clone()),
                },
            );
            let mut body = indent_block(&body, theme.indent);
            if streaming {
                if let Some((at, _)) = body.rmatch_indices('\n').next() {
                    let _ = at;
                }
                body.push_str(&theme.cursor_glyph);
            }
            body
        }
        ChatItem::Tool {
            name,
            args_text,
            status,
            result_text,
            ..
        } => {
            let pad = " ".repeat(theme.indent);
            let mut rows = vec![format!("{pad}{} {}", theme.tool_glyph, painter.bold(name))];
            if let Some(args) = args_text {
                let room = width.saturating_sub(
                    theme.indent
                        + crate::width::display_width(&theme.tool_glyph)
                        + crate::width::display_width(name)
                        + 2,
                );
                if room >= 4 {
                    rows[0].push_str(&format!(" {}", painter.dim(&truncate(args, room))));
                }
            }
            let body_pad = " ".repeat(theme.indent + 2);
            match status {
                ToolStatus::Running => rows.push(format!(
                    "{body_pad}{} {}",
                    painter.cyan(
                        theme
                            .frames
                            .get(frame % theme.frames.len().max(1))
                            .map(String::as_str)
                            .unwrap_or("")
                    ),
                    painter.dim("running")
                )),
                ToolStatus::Done | ToolStatus::Error => {
                    let ok = *status == ToolStatus::Done;
                    let glyph = if ok {
                        &theme.ok_glyph
                    } else {
                        &theme.error_glyph
                    };
                    let painted = if ok {
                        painter.green(glyph)
                    } else {
                        painter.red(glyph)
                    };
                    let result = result_text.as_deref().unwrap_or("");
                    if result.trim().is_empty() {
                        rows.push(format!(
                            "{body_pad}{painted} {}",
                            painter.dim(if ok { "done" } else { "failed" })
                        ));
                    } else {
                        let prefix = theme.indent + 2 + crate::width::display_width(glyph) + 1;
                        let content_width = width.saturating_sub(prefix).max(1);
                        let wrapped: Vec<String> = result
                            .replace("\r\n", "\n")
                            .replace('\r', "\n")
                            .split('\n')
                            .flat_map(|line| crate::width::wrap_text(line, content_width))
                            .collect();
                        let hidden = wrapped.len().saturating_sub(theme.tool_result_lines);
                        for (at, line) in wrapped.iter().take(theme.tool_result_lines).enumerate() {
                            if at == 0 {
                                rows.push(format!("{body_pad}{painted} {line}"));
                            } else {
                                rows.push(format!("{}{line}", " ".repeat(prefix)));
                            }
                        }
                        if hidden > 0 {
                            rows.push(format!(
                                "{}{}",
                                " ".repeat(prefix),
                                painter.dim(&format!("… {hidden} more lines"))
                            ));
                        }
                    }
                }
            }
            rows.join("\n")
        }
        ChatItem::System { text, tone, .. } => {
            let glyph = if *tone == SystemTone::Error {
                painter.red(&theme.notice_glyph)
            } else {
                painter.yellow(&theme.notice_glyph)
            };
            let prefix = format!("{}{glyph} ", " ".repeat(theme.indent));
            let prefix_width = theme.indent + crate::width::display_width(&theme.notice_glyph) + 1;
            crate::width::wrap_text(text, width.saturating_sub(prefix_width).max(1))
                .iter()
                .enumerate()
                .map(|(at, row)| {
                    if at == 0 {
                        format!("{prefix}{row}")
                    } else {
                        format!("{}{row}", " ".repeat(prefix_width))
                    }
                })
                .collect::<Vec<_>>()
                .join("\n")
        }
    }
}

/// Render a full transcript, separating items with a blank line.
pub fn render_transcript(items: &[ChatItem], options: &RenderOptions<'_>) -> String {
    items
        .iter()
        .map(|item| render_item(item, options))
        .filter(|block| !block.is_empty())
        .collect::<Vec<_>>()
        .join("\n\n")
}

/// Render welcome text as indented Markdown.
pub fn render_welcome(text: &str, options: &RenderOptions<'_>) -> String {
    let (width, painter, theme, _) = render_context(options);
    indent_block(
        &render_markdown(
            text,
            &MarkdownOptions {
                width: Some(width.saturating_sub(theme.indent).max(1)),
                painter: Some(&painter),
                code_bar: Some(theme.code_bar.clone()),
                quote_bar: Some(theme.quote_bar.clone()),
                bullet: Some(theme.bullet.clone()),
            },
        ),
        theme.indent,
    )
}

/// Options for rendering the multi-line composer.
pub struct ComposerRenderOptions<'a> {
    pub base: RenderOptions<'a>,
    pub matches: Option<&'a [SlashCommand]>,
    pub hint: bool,
}

/// Render the composer buffer with cursor, optional slash menu and hint.
pub fn render_composer(value: &str, cursor: usize, options: &ComposerRenderOptions<'_>) -> String {
    let (width, painter, theme, _) = render_context(&options.base);
    let glyph_width = crate::width::display_width(&theme.prompt_glyph) + 1;
    let inner_width = width.saturating_sub(glyph_width).max(1);
    let safe_cursor = cursor.min(value.len());
    let mut rows = Vec::new();
    let mut start = 0usize;
    for (line_index, line) in value.split('\n').enumerate() {
        let end = start + line.len();
        let marked = if safe_cursor >= start && safe_cursor <= end {
            format!(
                "{}{}{}",
                &line[..safe_cursor - start],
                theme.cursor_glyph,
                &line[safe_cursor - start..]
            )
        } else {
            line.to_string()
        };
        let wrapped = crate::width::wrap_text(&marked, inner_width);
        for (at, row) in wrapped.iter().enumerate() {
            if line_index == 0 && at == 0 {
                rows.push(format!("{} {row}", painter.cyan(&theme.prompt_glyph)));
            } else {
                rows.push(format!("{}{row}", " ".repeat(glyph_width)));
            }
        }
        start = end + 1;
    }
    if rows.is_empty() {
        rows.push(format!(
            "{} {}",
            painter.cyan(&theme.prompt_glyph),
            theme.cursor_glyph
        ));
    }
    if let Some(matches) = options.matches.filter(|matches| !matches.is_empty()) {
        rows.push(String::new());
        for command in matches.iter().take(6) {
            let name = format!("/{}", command.name);
            let room = width.saturating_sub(glyph_width + crate::width::display_width(&name) + 1);
            let desc = if room > 4 {
                format!(
                    " {}",
                    painter.dim(&truncate(&command.description, room - 1))
                )
            } else {
                String::new()
            };
            rows.push(format!("{}{name}{desc}", " ".repeat(glyph_width)));
        }
    }
    if options.hint {
        rows.push(String::new());
        rows.push(format!(
            "{}{}",
            " ".repeat(glyph_width),
            painter.dim("Enter send · Ctrl+J newline · /help")
        ));
    }
    rows.join("\n")
}
