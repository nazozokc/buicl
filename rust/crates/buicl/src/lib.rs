//! buicl core — a zero-dependency, type-safe CLI toolkit.
//!
//! Declare a command tree once; parsing, validation, help and exit codes all
//! come from that declaration. This crate with no features enabled is the
//! whole of `@buicl/mini`; the default features add prompts, configuration,
//! completion and manpages on top (`@buicl/full` equivalent).
//!
//! The public API is built from `Arc<dyn Fn(...)>` hook and renderer types
//! throughout, so `clippy::type_complexity` is allowed crate-wide: the
//! long signatures are the API surface, spelled out at each field.
#![allow(clippy::type_complexity)]

pub mod arg;
#[cfg(feature = "chat")]
pub mod chat;
pub mod cli;
pub mod command;
pub mod compile;
#[cfg(feature = "completion")]
pub mod completion;
#[cfg(feature = "config")]
pub mod config;
pub mod describe;
pub mod errors;
pub mod help;
pub mod io;
#[cfg(feature = "manpage")]
pub mod manpage;
pub mod messages;
pub mod parse;
pub mod plugin;
#[cfg(feature = "prompt")]
pub mod prompt;
#[cfg(feature = "render")]
pub mod render;
pub mod style;
pub mod suggest;
pub mod testing;
pub mod util;
pub mod validate;
pub mod width;

pub use arg::{
    boolean, count, custom, number, one_of, positional, string, ArgKind, ArgSpec, Deprecated,
    Value, Values,
};
#[cfg(feature = "chat")]
pub use chat::{
    composer_key, create_chat_state, create_commands, default_theme, help_text, match_commands,
    reduce_chat, render_composer, render_inline, render_item, render_markdown, render_transcript,
    render_welcome, resolve_slash, resolve_theme, tail_lines, truncate, AssistantStatus,
    ChatAction, ChatItem, ChatState, ChatTheme, ComposerEvent, ComposerRenderOptions,
    MarkdownOptions, RenderOptions, SlashCommand, SlashOutcome, SlashResolution, SystemTone,
    ToolStatus,
};
pub use cli::{create_cli, define_cli, main, Cli, CliConfig, DefineError};
pub use command::{
    AfterRunFn, CliInfo, Command, CompletionContext, CompletionFn, CompletionProvider, HookFn,
    Hooks, ManpageOptions, OnErrorFn, RunContext, RunFn, RunOutcome, Shell,
};
#[cfg(feature = "completion")]
pub use completion::{render_completion, SUPPORTED_SHELLS};
#[cfg(feature = "config")]
pub use config::{
    apply_env_overrides, assert_app_name, config_exists, config_path, config_paths, config_roots,
    find_up, is_plain_object, load_config, merge_defaults, parse_json, resolve_config_path,
    save_config, stringify_json, strip_proto_keys, ConfigError, ConfigLocation, ConfigPathOptions,
    ConfigSource, JsonConfig, JsonValue, LoadConfigOptions, Pretty, SaveConfigOptions,
};
pub use errors::{InvalidValueError, UnknownCommandError, UnknownOptionError, UsageError};
pub use io::{create_io, Io, RealIo};
#[cfg(feature = "manpage")]
pub use manpage::{render_manpage, ManpageSectionError};
pub use messages::{default_messages, ja_messages, Messages, PartialMessages};
pub use plugin::{
    compose_completion, define_plugin, ParsedInvocation, Plugin, PluginCliInfo, PluginCommandInfo,
    PluginContribution, PluginSetup, RuntimeHooks,
};
#[cfg(feature = "prompt")]
pub use prompt::{
    apply_edit, parse_keys, render_edit, start_edit, AutocompleteOptions, CheckboxOptions,
    ConfirmOptions, ControlKey, DateOptions, DateValue, EditorOptions, FilterListConfig, Key,
    MatchKind, MultilineOptions, NumberOptions, PasswordOptions, PromptCancelledError, PromptError,
    PromptResult, PromptSession, SearchOptions, SelectOptions, TextOptions,
};
#[cfg(feature = "render")]
pub use render::{
    columns, logger, spinner, table, Align, ColumnsOptions, Direction, LogLevel, Logger,
    LoggerOptions, MaxWidth, Spinner, SpinnerOptions, TableOptions,
};
pub use style::{create_painter, detect_color, Painter};
pub use testing::CaptureIo;
pub use width::{display_width, pad_end, strip_ansi, wrap_text};
