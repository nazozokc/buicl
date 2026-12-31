import { describe, expect, it } from "vitest";
import { createChatState, reduceChat } from "../src/state.ts";

describe("chat state reducer", () => {
  it("starts empty with monotonic ids", () => {
    const state = createChatState();
    expect(state.items).toEqual([]);
    expect(state.nextId).toBe(1);
    expect(state.draft).toBe("");
  });

  it("appends a user message and records history", () => {
    let state = createChatState();
    state = reduceChat(state, { type: "submit", text: "hello" });
    expect(state.items).toEqual([{ id: 1, kind: "user", text: "hello" }]);
    expect(state.history).toEqual(["hello"]);
    expect(state.draft).toBe("");
    expect(state.cursor).toBe(0);
  });

  it("does not duplicate consecutive history entries", () => {
    let state = createChatState();
    state = reduceChat(state, { type: "submit", text: "hi" });
    state = reduceChat(state, { type: "submit", text: "hi" });
    expect(state.history).toEqual(["hi"]);
  });

  it("streams an assistant message through start/delta/finish", () => {
    let state = createChatState();
    state = reduceChat(state, { type: "assistantStart" });
    state = reduceChat(state, { type: "delta", text: "hel" });
    state = reduceChat(state, { type: "delta", text: "lo" });
    expect(state.items[0]).toMatchObject({ kind: "assistant", text: "hello", status: "streaming" });
    state = reduceChat(state, { type: "assistantFinish" });
    expect(state.items[0]).toMatchObject({ status: "done" });
  });

  it("ignores deltas without a streaming assistant", () => {
    const state = createChatState();
    expect(reduceChat(state, { type: "delta", text: "x" })).toBe(state);
  });

  it("opens and closes tool cards", () => {
    let state = createChatState();
    state = reduceChat(state, {
      type: "toolStart",
      callId: "t1",
      name: "read",
      argsText: "a.ts",
    });
    expect(state.items[0]).toMatchObject({ kind: "tool", status: "running", name: "read" });
    state = reduceChat(state, {
      type: "toolEnd",
      callId: "t1",
      status: "done",
      resultText: "ok",
    });
    expect(state.items[0]).toMatchObject({ status: "done", resultText: "ok" });
  });

  it("appends system notices", () => {
    const state = reduceChat(createChatState(), { type: "system", text: "hi" });
    expect(state.items[0]).toMatchObject({ kind: "system", tone: "info" });
  });

  it("clears items but keeps history", () => {
    let state = createChatState(["old"]);
    state = reduceChat(state, { type: "submit", text: "new" });
    state = reduceChat(state, { type: "clear" });
    expect(state.items).toEqual([]);
    expect(state.history).toContain("new");
  });

  it("navigates history up and restores the draft on down", () => {
    let state = createChatState(["one", "two"]);
    state = reduceChat(state, { type: "edit", value: "draft", cursor: 5 });
    state = reduceChat(state, { type: "historyPrev" });
    expect(state.draft).toBe("two");
    state = reduceChat(state, { type: "historyPrev" });
    expect(state.draft).toBe("one");
    state = reduceChat(state, { type: "historyNext" });
    expect(state.draft).toBe("two");
    state = reduceChat(state, { type: "historyNext" });
    expect(state.draft).toBe("draft");
    expect(state.cursor).toBe(5);
  });

  it("does not move history past the oldest entry", () => {
    let state = createChatState(["one"]);
    state = reduceChat(state, { type: "historyPrev" });
    const again = reduceChat(state, { type: "historyPrev" });
    expect(again.draft).toBe("one");
  });

  it("editing after history navigation leaves history mode", () => {
    let state = createChatState(["one"]);
    state = reduceChat(state, { type: "historyPrev" });
    state = reduceChat(state, { type: "edit", value: "x", cursor: 1 });
    expect(state.historyIndex).toBeNull();
  });
});
