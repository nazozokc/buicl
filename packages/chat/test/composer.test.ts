import type { Key } from "@buicl/prompt";
import { describe, expect, it } from "vitest";
import { composerKey } from "../src/composer.ts";
import { createCommands } from "../src/commands.ts";
import { createChatState, reduceChat } from "../src/state.ts";

const commands = createCommands();
const withDraft = (draft: string, cursor = draft.length) =>
  reduceChat(createChatState(), { type: "edit", value: draft, cursor });

describe("composerKey", () => {
  it("types characters into the draft", () => {
    const event = composerKey(createChatState(), { type: "char", value: "a" }, commands);
    expect(event).toEqual({
      type: "action",
      action: { type: "edit", value: "a", cursor: 1 },
    });
  });

  it("submits a non-empty draft on Enter", () => {
    const event = composerKey(withDraft("hi"), { type: "enter" }, commands);
    expect(event).toEqual({ type: "submit", text: "hi" });
  });

  it("ignores Enter on an empty draft", () => {
    expect(composerKey(createChatState(), { type: "enter" }, commands).type).toBe("noop");
  });

  it("inserts a newline on the newline key", () => {
    const event = composerKey(withDraft("a"), { type: "newline" }, commands);
    expect(event).toEqual({
      type: "action",
      action: { type: "edit", value: "a\n", cursor: 2 },
    });
  });

  it("completes a slash command on Tab", () => {
    const event = composerKey(withDraft("/he", 3), { type: "tab" }, commands);
    expect(event).toEqual({
      type: "action",
      action: { type: "edit", value: "/help ", cursor: 6 },
    });
  });

  it("navigates history with Up on the first line", () => {
    const state = reduceChat(createChatState(["old"]), {
      type: "edit",
      value: "",
      cursor: 0,
    });
    const event = composerKey(state, { type: "up" }, commands);
    expect(event).toEqual({ type: "action", action: { type: "historyPrev" } });
  });

  it("moves the cursor up inside a multiline draft", () => {
    const state = withDraft("aa\nbb"); // cursor at end of the second line
    const event = composerKey(state, { type: "up" }, commands);
    expect(event.type).toBe("action");
    if (event.type === "action" && event.action.type === "edit") {
      expect(event.action.cursor).toBe(2);
    }
  });

  it("maps Ctrl+C to sigint", () => {
    expect(composerKey(createChatState(), { type: "cancel" }, commands)).toEqual({
      type: "sigint",
    });
  });

  it("maps Ctrl+D on an empty draft to exit", () => {
    const key: Key = { type: "control", key: "d" };
    expect(composerKey(createChatState(), key, commands)).toEqual({ type: "exit" });
  });

  it("ignores unrelated keys", () => {
    expect(composerKey(createChatState(), { type: "pageup" }, commands).type).toBe("noop");
  });
});
