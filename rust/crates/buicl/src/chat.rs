//! The inline conversation UI: pure state, renderers, slash commands,
//! composer key mapping and Markdown rendering.
//!
//! The TypeScript package under `packages/chat` shares the same vocabulary;
//! this module is split by responsibility:
//!
//! - [`types`]    — transcript items, [`ChatState`] and status enums
//! - [`theme`]    — glyphs, frames and layout constants
//! - [`commands`] — the slash-command registry and line resolution
//! - [`state`]    — the pure [`reduce_chat`] reducer
//! - [`composer`] — key-to-event mapping for the draft buffer
//! - [`render`]   — transcript, tool-card, welcome and composer renderers
//! - [`markdown`] — the terminal Markdown subset
//!
//! The public items are re-exported here so both `buicl::chat::*` and the
//! crate-root re-exports in `lib.rs` keep their paths unchanged.

mod commands;
mod composer;
mod markdown;
mod render;
mod state;
mod theme;
mod types;

pub use commands::{
    create_commands, help_text, match_commands, resolve_slash, SlashCommand, SlashOutcome,
    SlashResolution,
};
pub use composer::{composer_key, ComposerEvent};
pub use markdown::{render_inline, render_markdown, MarkdownOptions};
pub use render::{
    render_composer, render_item, render_transcript, render_welcome, tail_lines, truncate,
    ComposerRenderOptions, RenderOptions,
};
pub use state::{create_chat_state, reduce_chat, ChatAction};
pub use theme::{default_theme, resolve_theme, ChatTheme};
pub use types::{AssistantStatus, ChatItem, ChatState, SystemTone, ToolStatus};
