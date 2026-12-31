//! The inline conversation UI: pure state, renderers, slash commands and
//! the composer key mapping. The interactive loop (`chat`) shares this
//! vocabulary with the TypeScript side.

// --------------------------------------------------------------------- types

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

// --------------------------------------------------------------------- theme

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

// ---------------------------------------------------------------- slash commands

/// A user-registered slash command.
#[derive(Clone)]
pub struct SlashCommand {
    pub name: String,
    pub aliases: Vec<String>,
    pub description: String,
    pub run: fn(&str) -> SlashOutcome,
}

/// Result of one slash command invocation.
pub enum SlashOutcome {
    Continue,
    Clear,
    Exit,
    Notice {
        text: String,
        tone: Option<SystemTone>,
    },
}

/// Result of resolving a submitted line against the command registry.
pub enum SlashResolution {
    /// Matched command with its arguments.
    Matched { command: SlashCommand, args: String },
    /// Unknown command name.
    Unknown { name: String },
}

/// Render the `/help` listing as plain lines.
pub fn help_text(commands: &[SlashCommand]) -> String {
    let mut out = String::from("Commands:\n");
    for command in commands {
        let mut names = vec![format!("/{}", command.name)];
        for alias in &command.aliases {
            names.push(format!("/{}", alias));
        }
        out.push_str(&format!(
            "  {} - {}\n",
            names.join(", "),
            command.description
        ));
    }
    out
}

/// Build the command registry: `/help`, `/clear`, `/exit` plus caller commands.
/// Caller commands cannot shadow the built-in names; duplicates are ignored.
pub fn create_commands(extra: &[SlashCommand]) -> Vec<SlashCommand> {
    let builtin_names = ["help", "clear", "exit", "quit", "q", "?"];
    let user: Vec<SlashCommand> = extra
        .iter()
        .filter(|command| !builtin_names.contains(&command.name.to_lowercase().as_str()))
        .cloned()
        .collect();
    let all = vec![
        SlashCommand {
            name: "help".to_string(),
            aliases: vec!["?".to_string()],
            description: "Show available commands".to_string(),
            run: builtin_help,
        },
        SlashCommand {
            name: "clear".to_string(),
            aliases: vec![],
            description: "Clear the conversation".to_string(),
            run: builtin_clear,
        },
        SlashCommand {
            name: "exit".to_string(),
            aliases: vec!["quit".to_string(), "q".to_string()],
            description: "Exit the chat".to_string(),
            run: builtin_exit,
        },
    ];
    let mut all = all;
    all.extend(user);
    all
}

fn builtin_help(_: &str) -> SlashOutcome {
    // The help text is produced by `help_text` at render time.
    SlashOutcome::Continue
}

fn builtin_clear(_: &str) -> SlashOutcome {
    SlashOutcome::Clear
}

fn builtin_exit(_: &str) -> SlashOutcome {
    SlashOutcome::Exit
}

/// Parse a line as a slash command.
pub fn resolve_slash(input: &str, commands: &[SlashCommand]) -> Option<SlashResolution> {
    let trimmed = input.trim();
    if !trimmed.starts_with('/') {
        return None;
    }
    let space = trimmed.find(char::is_whitespace);
    let (raw_name, args) = match space {
        None => (trimmed[1..].to_string(), String::new()),
        Some(at) => (
            trimmed[1..at].to_string(),
            trimmed[at + 1..].trim().to_string(),
        ),
    };
    let name = raw_name.to_lowercase();
    let command = commands.iter().find(|candidate| {
        candidate.name.to_lowercase() == name
            || candidate
                .aliases
                .iter()
                .any(|alias| alias.to_lowercase() == name)
    });
    match command {
        Some(command) => Some(SlashResolution::Matched {
            command: command.clone(),
            args,
        }),
        None => Some(SlashResolution::Unknown { name: raw_name }),
    }
}

/// Commands whose name or alias starts with the current slash token.
pub fn match_commands(draft: &str, commands: &[SlashCommand]) -> Vec<SlashCommand> {
    let trimmed = draft.trim_start();
    if !trimmed.starts_with('/') || trimmed[1..].contains(char::is_whitespace) {
        return Vec::new();
    }
    let prefix = trimmed[1..].to_lowercase();
    if prefix.is_empty() {
        return commands.to_vec();
    }
    commands
        .iter()
        .filter(|command| {
            command.name.to_lowercase().starts_with(&prefix)
                || command
                    .aliases
                    .iter()
                    .any(|alias| alias.to_lowercase().starts_with(&prefix))
        })
        .cloned()
        .collect()
}

// ---------------------------------------------------------------------- state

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

// -------------------------------------------------------------------- composer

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

// --------------------------------------------------------------------- rendering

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

// ------------------------------------------------------------------ markdown impl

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
