//! A small zero-dependency Markdown subset renderer for chat transcripts.

/// Markdown rendering options.
pub struct MarkdownOptions<'a> {
    pub width: Option<usize>,
    pub painter: Option<&'a crate::style::Painter>,
    pub code_bar: Option<String>,
    pub quote_bar: Option<String>,
    pub bullet: Option<String>,
}

fn inline_spans(source: &str, painter: &crate::style::Painter) -> String {
    let mut out = String::new();
    let mut rest = source;
    while !rest.is_empty() {
        if rest.starts_with("**") {
            if let Some(end) = rest[2..].find("**") {
                out.push_str(&painter.bold(&rest[2..end + 2]));
                rest = &rest[end + 4..];
                continue;
            }
        }
        if rest.starts_with('`') {
            if let Some(end) = rest[1..].find('`') {
                out.push_str(&painter.cyan(&rest[1..end + 1]));
                rest = &rest[end + 2..];
                continue;
            }
        }
        if rest.starts_with('*') {
            if let Some(end) = rest[1..].find('*') {
                out.push_str(&painter.italic(&rest[1..end + 1]));
                rest = &rest[end + 2..];
                continue;
            }
        }
        if rest.starts_with('[') {
            if let Some(label_end) = rest.find("](") {
                if let Some(url_tail) = rest[label_end + 2..].find(')') {
                    let url_end = label_end + 2 + url_tail;
                    out.push_str(&painter.cyan(&rest[1..label_end]));
                    out.push_str(&painter.dim(&format!(" ({})", &rest[label_end + 2..url_end])));
                    rest = &rest[url_end + 1..];
                    continue;
                }
            }
        }
        let ch = rest.chars().next().expect("non-empty rest");
        out.push(ch);
        rest = &rest[ch.len_utf8()..];
    }
    out
}

/// Render one inline Markdown line and wrap it to terminal width.
pub fn render_inline(text: &str, width: usize, painter: &crate::style::Painter) -> Vec<String> {
    // Keep wrapping independent of ANSI styles: strip the supported markers for
    // measuring, then apply styling to each final row.
    let plain = inline_spans(text, &crate::style::create_painter(false));
    crate::width::wrap_text(&plain, width.max(1))
        .iter()
        .map(|row| inline_spans(row, painter))
        .collect()
}

/// Render a useful terminal-oriented Markdown subset.
pub fn render_markdown(source: &str, options: &MarkdownOptions<'_>) -> String {
    let width = options.width.unwrap_or(80).max(1);
    let fallback = crate::style::create_painter(false);
    let painter = options.painter.unwrap_or(&fallback);
    let code_bar = options.code_bar.as_deref().unwrap_or("│");
    let quote_bar = options.quote_bar.as_deref().unwrap_or("│");
    let bullet = options.bullet.as_deref().unwrap_or("•");
    let normalized = source.replace("\r\n", "\n").replace('\r', "\n");
    let lines: Vec<&str> = normalized.split('\n').collect();
    let mut blocks: Vec<Vec<String>> = Vec::new();
    let mut index = 0;
    while index < lines.len() {
        let line = lines[index];
        let trimmed = line.trim();
        if trimmed.is_empty() {
            index += 1;
            continue;
        }
        if line.trim_start().starts_with("```") {
            let lang = line.trim_start().trim_start_matches('`').trim();
            let mut block = Vec::new();
            if !lang.is_empty() {
                block.push(painter.dim(lang));
            }
            index += 1;
            while index < lines.len() && !lines[index].trim().starts_with("```") {
                let inner_width = width
                    .saturating_sub(crate::width::display_width(code_bar) + 1)
                    .max(1);
                for row in crate::width::wrap_text(lines[index], inner_width) {
                    block.push(format!("{} {row}", painter.dim(code_bar)));
                }
                index += 1;
            }
            if index < lines.len() {
                index += 1;
            }
            blocks.push(block);
            continue;
        }
        let heading = line.trim_start();
        let level = heading.chars().take_while(|ch| *ch == '#').count();
        if (1..=6).contains(&level) && heading.chars().nth(level) == Some(' ') {
            let body = heading[level + 1..].trim().trim_end_matches('#').trim_end();
            let rows = render_inline(body, width, painter)
                .into_iter()
                .map(|row| if level <= 2 { painter.bold(&row) } else { row })
                .collect();
            blocks.push(rows);
            index += 1;
            continue;
        }
        if trimmed.len() >= 3 && trimmed.chars().all(|ch| matches!(ch, '-' | '*' | '_')) {
            blocks.push(vec![painter.dim(&"─".repeat(width))]);
            index += 1;
            continue;
        }
        if let Some(quoted) = trimmed.strip_prefix('>').map(str::trim_start) {
            let inner_width = width
                .saturating_sub(crate::width::display_width(quote_bar) + 1)
                .max(1);
            let rows = render_inline(quoted, inner_width, painter)
                .into_iter()
                .map(|row| format!("{} {row}", painter.dim(quote_bar)))
                .collect();
            blocks.push(rows);
            index += 1;
            continue;
        }
        if is_list_line(line) {
            let mut block = Vec::new();
            while index < lines.len() && is_list_line(lines[index]) {
                let current = lines[index];
                let indent = current.chars().take_while(|ch| ch.is_whitespace()).count();
                let text = current.trim_start();
                let nesting = "  ".repeat(indent / 2);
                let (marker, body) =
                    if text.starts_with("- ") || text.starts_with("* ") || text.starts_with("+ ") {
                        (format!("{nesting}{bullet}"), &text[2..])
                    } else {
                        let end = text.find(char::is_whitespace).unwrap_or(text.len());
                        (
                            format!("{nesting}{}.", text[..end].trim_end_matches(['.', ')'])),
                            text[end..].trim(),
                        )
                    };
                let marker_width = crate::width::display_width(&marker) + 1;
                for (at, row) in
                    render_inline(body, width.saturating_sub(marker_width).max(1), painter)
                        .iter()
                        .enumerate()
                {
                    if at == 0 {
                        block.push(format!("{marker} {row}"));
                    } else {
                        block.push(format!("{}{row}", " ".repeat(marker_width)));
                    }
                }
                index += 1;
            }
            blocks.push(block);
            continue;
        }
        let mut paragraph = Vec::new();
        while index < lines.len() {
            let current = lines[index];
            let t = current.trim();
            if t.is_empty()
                || current.trim_start().starts_with("```")
                || current.trim_start().starts_with('#')
                || t.starts_with('>')
                || is_list_line(current)
            {
                break;
            }
            paragraph.extend(render_inline(current, width, painter));
            index += 1;
        }
        if paragraph.is_empty() {
            index += 1;
        } else {
            blocks.push(paragraph);
        }
    }
    blocks
        .into_iter()
        .filter(|block| !block.is_empty())
        .map(|block| block.join("\n"))
        .collect::<Vec<_>>()
        .join("\n\n")
}

fn is_list_line(line: &str) -> bool {
    let text = line.trim_start();
    text.starts_with("- ") || text.starts_with("* ") || text.starts_with("+ ") || {
        let digits = text.chars().take_while(|ch| ch.is_ascii_digit()).count();
        digits > 0 && (text[digits..].starts_with(". ") || text[digits..].starts_with(") "))
    }
}
