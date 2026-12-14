import { describe, expect, it } from "vitest";
import { PromptCancelledError, search } from "../src/index.ts";
import { interactiveIO, promptIO } from "./io.ts";

describe("search prompt", () => {
  it("accepts a number in the fallback", async () => {
    const io = promptIO();
    const answer = search("Env", ["development", "staging", "production"] as const, io);
    io.input.end("2\n");
    await expect(answer).resolves.toBe("staging");
  });

  it("accepts a unique substring and retries ambiguous input", async () => {
    const io = promptIO();
    const answer = search("Env", ["development", "staging", "production"] as const, io);
    io.input.end("t\nstagi\n");
    await expect(answer).resolves.toBe("staging");
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(io.written()).toContain("Matches development, staging, production.");
  });

  it("honours caseSensitive", async () => {
    const io = promptIO();
    const answer = search("Name", ["Alpha", "beta"] as const, { ...io, caseSensitive: true });
    io.input.end("alpha\nAlpha\n");
    await expect(answer).resolves.toBe("Alpha");
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(io.written()).toContain('No match for "alpha".');
  });

  it("rejects an empty choice list", async () => {
    await expect(search("Env", [], promptIO())).rejects.toThrow(RangeError);
  });

  it("filters with typed text and arrow keys", async () => {
    const io = interactiveIO();
    const answer = search("Pick", ["alpha", "beta", "bravo"] as const, io);
    io.input.write("b");
    io.input.write("\u001b[B");
    io.input.write("\r");
    await expect(answer).resolves.toBe("bravo");
    expect(io.modes).toEqual([true, false]);
  });

  it("scrolls a long list and shows the remaining count", async () => {
    const io = interactiveIO();
    const answer = search("Pick", ["a1", "a2", "a3", "a4", "a5"] as const, { ...io, limit: 2 });
    io.input.write("\u001b[B");
    io.input.write("\u001b[B");
    io.input.write("\r");
    await expect(answer).resolves.toBe("a3");
    expect(io.written()).toContain("… 3 more");
  });

  it("includes spaces typed in the query", async () => {
    const io = interactiveIO();
    const answer = search("Pick", ["a b", "ab"] as const, io);
    io.input.write("a");
    io.input.write(" ");
    io.input.write("b");
    io.input.write("\r");
    await expect(answer).resolves.toBe("a b");
  });

  it("cancels on Ctrl-C", async () => {
    const io = interactiveIO();
    const answer = search("Pick", ["a"] as const, io);
    io.input.write("\u0003");
    await expect(answer).rejects.toBeInstanceOf(PromptCancelledError);
  });
});

describe("search editing on a terminal", () => {
  it("erases one grapheme at a time", async () => {
    const io = interactiveIO();
    const answer = search("Pick", ["😀x", "y"] as const, io);
    io.input.write("😀");
    io.input.write("\u007f");
    io.input.write("x");
    io.input.write("\r");
    await expect(answer).resolves.toBe("😀x");
  });

  it("clears the query with Ctrl-U", async () => {
    const io = interactiveIO();
    const answer = search("Pick", ["alpha"] as const, io);
    io.input.write("zzz");
    io.input.write("\u0015");
    io.input.write("alp");
    io.input.write("\r");
    await expect(answer).resolves.toBe("alpha");
  });

  it("cancels on Escape", async () => {
    const io = interactiveIO();
    const answer = search("Pick", ["a"] as const, io);
    io.input.write("\u001b");
    await expect(answer).rejects.toBeInstanceOf(PromptCancelledError);
  });
});
