/**
 * `@buicl/chat` — an inline, AI-agent-style conversation UI built on the
 * core width/style helpers and the prompt key/editor primitives.
 *
 * `chat()` runs the loop; everything else (state reducer, markdown and
 * transcript renderers, slash commands, composer key mapping) is a pure
 * function and is exported for custom surfaces and tests.
 */

export { chat } from "./chat.ts";
export {
  createCommands,
  helpText,
  matchCommands,
  resolveSlash,
} from "./commands.ts";
export type { SlashResolution } from "./commands.ts";
export { composerKey } from "./composer.ts";
export type { ComposerEvent } from "./composer.ts";
export { renderInline, renderMarkdown } from "./markdown.ts";
export type { MarkdownOptions } from "./markdown.ts";
export {
  renderComposer,
  renderItem,
  renderTranscript,
  renderWelcome,
  tailLines,
  truncate,
} from "./render.ts";
export type { ComposerRenderOptions } from "./render.ts";
export { createChatState, reduceChat } from "./state.ts";
export type { ChatAction } from "./state.ts";
export { defaultTheme, resolveTheme } from "./theme.ts";
export type {
  AssistantStatus,
  ChatController,
  ChatExitReason,
  ChatHandler,
  ChatItem,
  ChatOptions,
  ChatResult,
  ChatState,
  ChatTheme,
  RenderOptions,
  SlashCommand,
  SlashOutcome,
  SystemTone,
  ToolEnd,
  ToolStart,
  ToolStatus,
} from "./types.ts";
