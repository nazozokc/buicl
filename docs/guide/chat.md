# Chat UI

`@buicl/full/chat` provides the inline conversation surface common to AI
agent CLIs: a scrolling transcript of user / assistant / tool messages,
Markdown rendering, token streaming, tool-call cards, slash commands, input
history and a multi-line composer.

It is **provider-agnostic**. buicl renders and owns the conversation state;
your handler supplies every assistant turn, so no HTTP client, SDK or runtime
dependency is involved. The same module works over any streams and keeps
output deterministic when piped or captured.

```ts
import { chat } from "@buicl/full/chat";

await chat({
  handler: async (input, ctl) => {
    ctl.toolStart({ name: "search_docs", args: { query: input } });
    for await (const chunk of streamFromYourModel(input)) {
      ctl.delta(chunk); // append assistant text
    }
  },
});
```

## `chat(options)`

```ts
interface ChatOptions {
  handler: ChatHandler;                 // supplies every assistant turn
  commands?: readonly SlashCommand[];  // extra slash commands
  history?: readonly string[];          // preloaded arrow-up history
  welcome?: string;                     // Markdown banner printed first
  markdown?: boolean;                   // render assistant Markdown (default true)
  width?: number;                       // override terminal width
  color?: boolean;                      // override colour detection
  theme?: Partial<ChatTheme>;           // glyphs, indent, caps, spinner frames
  hints?: boolean;                      // show the composer key hint (TTY)
  input?: Readable;
  output?: Writable;
}

interface ChatResult {
  exitReason: "exit" | "eof" | "interrupt";
  items: readonly ChatItem[];
  history: readonly string[];
}
```

`chat()` never calls `process.exit`; it returns when the user runs `/exit`,
presses Ctrl-D on an empty composer, closes stdin, or confirms Ctrl-C twice.

## The handler and `ChatController`

```ts
type ChatHandler = (input: string, ctl: ChatController) => void | Promise<void>;

interface ChatController {
  readonly signal: AbortSignal;         // aborted on Ctrl-C / Escape
  delta(text: string): void;            // append assistant text
  toolStart(call: ToolStart): string;   // open a tool card, returns its id
  toolEnd(call: ToolEnd): void;         // close a tool card
  notice(text: string, tone?: "info" | "error"): void;
}
```

- `delta()` appends to one streaming assistant message; the first delta opens
  it. A tool call closes the current text segment, so text before and after a
  tool renders as separate messages in event order.
- `toolStart({ name, id?, args? })` returns the call id (an internal id is
  generated when omitted). `args` are compacted to one line and truncated.
- `toolEnd({ id, ok?, result? })` marks the card `done` / `error` and shows a
  capped result body.
- A rejected handler is rendered as an error notice instead of crashing the
  loop.

```ts
await chat({
  async handler(input, ctl) {
    const id = ctl.toolStart({ name: "read_file", args: { path: "a.ts" } });
    const content = await fs.readFile("a.ts", "utf8");
    ctl.toolEnd({ id, result: content });
    ctl.delta(`Read ${content.length} chars for “${input}”.`);
  },
});
```

## Slash commands

`/help`, `/clear` and `/exit` (with `/quit`, `/q` and `/?` aliases) are built
in. Register your own with `commands`:

```ts
import type { SlashCommand } from "@buicl/full/chat";

const model: SlashCommand = {
  name: "model",
  description: "Show or switch the model",
  run(args) {
    if (args) return { type: "notice", text: `model set to ${args}` };
    return { type: "notice", text: "current model: demo-1" };
  },
};

await chat({ commands: [model], handler });
```

A command returns one of `{ type: "continue" }`, `{ type: "clear" }`,
`{ type: "exit" }` or `{ type: "notice", text, tone? }`. Unknown `/name`
input prints an error notice and keeps the session alive. On a TTY, typing `/`
shows a filtered command menu and Tab completes the first match.

## Composer keys (TTY)

| Key | Action |
| --- | --- |
| Enter | Send the draft |
| Ctrl-J (`\n`) | Insert a newline (multi-line draft) |
| ↑ / ↓ | Move across draft lines; on the first/last line, walk history |
| ← / →, Home / End, Delete, Backspace | Grapheme-aware editing |
| Ctrl-A / E / U / W / K | Line editing |
| Tab | Complete the highlighted slash command |
| Ctrl-C | Clear a non-empty draft; press twice on an empty draft to exit |
| Ctrl-D | Exit when the draft is empty |
| Esc / Ctrl-C while streaming | Abort the current turn via `ctl.signal` |

## Pipes, tests and non-TTY output

When either stream is not a TTY (pipes, CI, captured test streams), the loop
uses plain line input: one line is one message, a trailing `\` continues a
line, and no cursor escapes or spinner frames are emitted. Finalized blocks
are printed once, so output is deterministic.

```ts
import { promptStreams } from "@buicl/full/testing";
import { chat } from "@buicl/full/chat";

const io = promptStreams("hello\n/exit\n");
await chat({
  input: io.input,
  output: io.output,
  color: false,
  handler: (_text, ctl) => ctl.delta("hi"),
});
expect(io.written()).toContain("hi");
```

For raw-key behaviour, drive `chat()` with TTY-shaped streams
(`isTTY = true`, a `setRawMode` stub) and write key sequences, awaiting a
short tick between a submitted turn and the `/exit` keys: keys arriving while
a turn runs are treated as cancellation input.

## Pure renderers and state

The loop is a thin shell over exported pure functions, so you can render a
transcript without running the interactive loop:

```ts
import {
  createChatState,
  reduceChat,
  renderTranscript,
  renderMarkdown,
} from "@buicl/full/chat";

let state = createChatState();
state = reduceChat(state, { type: "submit", text: "hi" });
state = reduceChat(state, { type: "assistantStart" });
state = reduceChat(state, { type: "delta", text: "**bold**" });
state = reduceChat(state, { type: "assistantFinish" });

console.log(renderTranscript(state.items, { width: 80, color: false }));
console.log(renderMarkdown("# Title\n\n- one\n- two"));
```

Exports include `renderMarkdown`, `renderInline`, `renderTranscript`,
`renderItem`, `renderComposer`, `renderWelcome`, `tailLines`, `truncate`,
`createChatState`, `reduceChat`, `composerKey`, `createCommands`,
`resolveSlash`, `matchCommands`, `defaultTheme` and `resolveTheme`.

## Markdown subset

Headings (`#`–`######`), paragraphs (single newlines preserved), unordered and
ordered lists (two-space nesting), fenced code blocks (with a language label
and a left bar), block quotes, horizontal rules, and inline `` `code` ``,
`**bold**`, `*italic*` and `[label](url)` are supported. Width is measured in
terminal cells via the core width helpers, so CJK and emoji wrap correctly.

## Rust

The `buicl` crate's `chat` feature (included in its default features) provides
Rust-native conversation state, a reducer, slash-command matching, composer
key mapping, and terminal Markdown/transcript renderers. It is a pure building
block API; the Rust crate does not currently provide the TypeScript package's
`chat()` orchestration loop or asynchronous streaming handler.
