#![cfg(feature = "chat")]

use buicl::chat::{
    create_chat_state, create_commands, reduce_chat, render_markdown, resolve_slash, ChatAction,
    ChatItem, MarkdownOptions, SystemTone, ToolStatus,
};
use buicl::style::create_painter;

#[test]
fn reducer_appends_user_and_streaming_assistant() {
    let state = create_chat_state(&[]);
    let state = reduce_chat(
        state,
        ChatAction::Submit {
            text: "hello".into(),
        },
    );
    let state = reduce_chat(state, ChatAction::AssistantStart);
    let state = reduce_chat(
        state,
        ChatAction::Delta {
            text: "world".into(),
        },
    );
    let state = reduce_chat(state, ChatAction::AssistantFinish { status: None });
    assert_eq!(state.history, vec!["hello"]);
    assert!(matches!(&state.items[0], ChatItem::User { text, .. } if text == "hello"));
    assert!(
        matches!(&state.items[1], ChatItem::Assistant { text, status, .. } if text == "world" && *status == buicl::chat::AssistantStatus::Done)
    );
}

#[test]
fn reducer_updates_tool_and_system_items() {
    let state = create_chat_state(&[]);
    let state = reduce_chat(
        state,
        ChatAction::ToolStart {
            call_id: "t1".into(),
            name: "search".into(),
            args_text: Some("{}".into()),
        },
    );
    let state = reduce_chat(
        state,
        ChatAction::ToolEnd {
            call_id: "t1".into(),
            status: ToolStatus::Done,
            result_text: Some("ok".into()),
        },
    );
    let state = reduce_chat(
        state,
        ChatAction::System {
            text: "notice".into(),
            tone: Some(SystemTone::Info),
        },
    );
    assert!(
        matches!(&state.items[0], ChatItem::Tool { status: ToolStatus::Done, result_text: Some(text), .. } if text == "ok")
    );
    assert!(matches!(&state.items[1], ChatItem::System { text, .. } if text == "notice"));
}

#[test]
fn history_navigation_restores_the_draft() {
    let state = create_chat_state(&["one".into(), "two".into()]);
    let state = reduce_chat(
        state,
        ChatAction::Edit {
            value: "draft".into(),
            cursor: 5,
        },
    );
    let state = reduce_chat(state, ChatAction::HistoryPrev);
    assert_eq!(state.draft, "two");
    let state = reduce_chat(state, ChatAction::HistoryNext);
    assert_eq!(state.draft, "draft");
}

#[test]
fn slash_commands_resolve_alias_and_unknown_name() {
    let commands = create_commands(&[]);
    assert!(matches!(
        resolve_slash("/q", &commands),
        Some(buicl::chat::SlashResolution::Matched { .. })
    ));
    assert!(
        matches!(resolve_slash("/missing", &commands), Some(buicl::chat::SlashResolution::Unknown { name }) if name == "missing")
    );
}

#[test]
fn markdown_renders_common_blocks() {
    let painter = create_painter(false);
    let options = MarkdownOptions {
        width: Some(40),
        painter: Some(&painter),
        code_bar: None,
        quote_bar: None,
        bullet: None,
    };
    assert_eq!(
        render_markdown("# Title\n\n- one\n- two\n\n> quote", &options),
        "Title\n\n• one\n• two\n\n│ quote"
    );
}
