import { describe, expect, it, vi } from "vitest";
import { chat } from "../src/chat.ts";
import type { ChatHandler } from "../src/types.ts";
import { settle, ttyIO } from "./io.ts";

/** Start the chat against fake TTY streams with a scripted handler. */
const startChat = (handler: ChatHandler, hints = false) => {
  const io = ttyIO();
  const done = chat({
    input: io.input,
    output: io.output,
    color: false,
    width: 80,
    hints,
    handler,
  });
  return { io, done };
};

describe("chat TTY loop", () => {
  it("types a message, streams the reply and exits via slash command", async () => {
    const seen: string[] = [];
    const { io, done } = startChat((text, ctl) => {
      seen.push(text);
      ctl.delta(`reply:${text}`);
    });

    io.input.write("hi\r");
    await settle();
    expect(io.written()).toContain("reply:hi");

    io.input.write("/exit\r");
    const result = await done;
    expect(result.exitReason).toBe("exit");
    expect(seen).toEqual(["hi"]);
    expect(result.history).toEqual(["hi"]);
    expect(io.modes).toContain(true);
    expect(io.modes[io.modes.length - 1]).toBe(false);
  });

  it("submits a multi-line draft with the newline key", async () => {
    const seen: string[] = [];
    const { io, done } = startChat((text) => {
      seen.push(text);
    });

    // 'a', Ctrl+J (\n), 'b', Enter (\r)
    io.input.write("a\nb\r");
    await settle();
    expect(seen).toEqual(["a\nb"]);

    io.input.write("\u0004"); // Ctrl+D on an empty composer exits
    const result = await done;
    expect(result.exitReason).toBe("exit");
  });

  it("aborts a running turn on Ctrl+C and exits on a second Ctrl+C", async () => {
    const { io, done } = startChat(
      (_text, ctl) =>
        new Promise<void>((resolve) => {
          ctl.signal.addEventListener("abort", () => resolve());
        }),
    );

    io.input.write("work\r");
    await settle();
    io.input.write("\u0003"); // cancel the running turn
    await settle();

    io.input.write("\u0003\u0003"); // first arms exit, second confirms
    const result = await done;
    expect(result.exitReason).toBe("interrupt");
  });

  it("clears a non-empty draft on Ctrl+C instead of exiting", async () => {
    const handler = vi.fn<ChatHandler>();
    const { io, done } = startChat(handler);

    io.input.write("abc\u0003"); // type then clear
    await settle();
    io.input.write("\u0004"); // now empty: Ctrl+D exits
    const result = await done;

    expect(result.exitReason).toBe("exit");
    expect(handler).not.toHaveBeenCalled();
  });

  it("clears the composer draft after a slash command", async () => {
    const seen: string[] = [];
    const { io, done } = startChat((text) => {
      seen.push(text);
    });

    io.input.write("/help\r");
    await settle();
    io.input.write("abc\r");
    await settle();

    // The slash line must not stay in the draft and get prepended to "abc".
    expect(seen).toEqual(["abc"]);
    expect(io.written()).not.toContain("Unknown command /helpabc");

    io.input.write("\u0004"); // empty composer: Ctrl+D exits
    const result = await done;
    expect(result.exitReason).toBe("exit");
  });
});
