/**
 * Pure conversation state: item/turn transitions and composer history.
 *
 * The chat loop dispatches one action per event; every function here returns a
 * new state and never performs IO, which makes the whole turn lifecycle
 * unit-testable and portable to the Rust reducer.
 */

import type { ChatItem, ChatState, SystemTone } from "./types.ts";

/** Create the initial state, optionally preloading input history. */
export const createChatState = (history: readonly string[] = []): ChatState => ({
  items: [],
  nextId: 1,
  history: [...history],
  historyIndex: null,
  savedDraft: "",
  draft: "",
  cursor: 0,
});

/** Actions that mutate conversation items or the composer buffer. */
export type ChatAction =
  | { readonly type: "submit"; readonly text: string }
  | { readonly type: "assistantStart" }
  | { readonly type: "delta"; readonly text: string }
  | {
    readonly type: "assistantFinish";
    readonly status?: "done" | "error";
  }
  | {
    readonly type: "toolStart";
    readonly callId: string;
    readonly name: string;
    readonly argsText?: string;
  }
  | {
    readonly type: "toolEnd";
    readonly callId: string;
    readonly status: "done" | "error";
    readonly resultText?: string;
  }
  | {
    readonly type: "system";
    readonly text: string;
    readonly tone?: SystemTone;
  }
  | { readonly type: "clear" }
  | { readonly type: "edit"; readonly value: string; readonly cursor: number }
  | { readonly type: "historyPrev" }
  | { readonly type: "historyNext" };

/** Distributive `Omit` so each union variant keeps its own fields. */
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
type NewItem = DistributiveOmit<ChatItem, "id">;

/** Append one item, allocating its id. */
const append = (state: ChatState, item: NewItem): ChatState => ({
  ...state,
  nextId: state.nextId + 1,
  items: [...state.items, { ...item, id: state.nextId } as ChatItem],
});

/** Update the single streaming assistant message. */
const updateStreaming = (
  state: ChatState,
  update: (item: Extract<ChatItem, { kind: "assistant" }>) => ChatItem,
): ChatState => {
  let found = false;
  const items = state.items.map((item) => {
    if (item.kind === "assistant" && item.status === "streaming" && !found) {
      found = true;
      return update(item as Extract<ChatItem, { kind: "assistant" }>);
    }
    return item;
  });
  return found ? { ...state, items } : state;
};

/** Apply one action and return the next state. */
export const reduceChat = (state: ChatState, action: ChatAction): ChatState => {
  switch (action.type) {
    case "submit": {
      const text = action.text;
      const history =
        text === "" || state.history[state.history.length - 1] === text
          ? state.history
          : [...state.history, text];
      const withUser = append(state, { kind: "user", text });
      return {
        ...withUser,
        history,
        historyIndex: null,
        savedDraft: "",
        draft: "",
        cursor: 0,
      };
    }

    case "assistantStart":
      return append(state, { kind: "assistant", text: "", status: "streaming" });

    case "delta":
      return updateStreaming(state, (item) => ({
        ...item,
        text: item.text + action.text,
      }));

    case "assistantFinish": {
      const status = action.status ?? "done";
      return updateStreaming(state, (item) => ({ ...item, status }));
    }

    case "toolStart":
      return append(state, {
        kind: "tool",
        callId: action.callId,
        name: action.name,
        ...(action.argsText === undefined ? {} : { argsText: action.argsText }),
        status: "running",
      });

    case "toolEnd": {
      const items = state.items.map((item) => {
        if (item.kind !== "tool" || item.callId !== action.callId) return item;
        return {
          ...item,
          status: action.status,
          ...(action.resultText === undefined ? {} : { resultText: action.resultText }),
        };
      });
      return { ...state, items };
    }

    case "system":
      return append(state, {
        kind: "system",
        text: action.text,
        tone: action.tone ?? "info",
      });

    case "clear":
      return { ...state, items: [], historyIndex: null, savedDraft: "", draft: "", cursor: 0 };

    case "edit":
      return {
        ...state,
        draft: action.value,
        cursor: action.cursor,
        historyIndex: null,
      };

    case "historyPrev": {
      if (state.history.length === 0) return state;
      if (state.historyIndex === null) {
        const index = state.history.length - 1;
        const draft = state.history[index] ?? "";
        return {
          ...state,
          savedDraft: state.draft,
          historyIndex: index,
          draft,
          cursor: draft.length,
        };
      }
      if (state.historyIndex === 0) return state;
      const index = state.historyIndex - 1;
      const draft = state.history[index] ?? "";
      return { ...state, historyIndex: index, draft, cursor: draft.length };
    }

    case "historyNext": {
      if (state.historyIndex === null) return state;
      if (state.historyIndex >= state.history.length - 1) {
        return {
          ...state,
          historyIndex: null,
          draft: state.savedDraft,
          cursor: state.savedDraft.length,
        };
      }
      const index = state.historyIndex + 1;
      const draft = state.history[index] ?? "";
      return { ...state, historyIndex: index, draft, cursor: draft.length };
    }

    default:
      return state;
  }
};
