import { describe, expect, it } from "vitest";
import {
  autocomplete,
  checkbox,
  confirm,
  date,
  multiline,
  number,
  PromptCancelledError,
  password,
  select,
  text,
} from "../src/index.ts";
import { interactiveIO, promptIO, ttyIO } from "./io.ts";

describe("text prompt", () => {
  it("returns input and applies a default to empty input", async () => {
    const first = promptIO();
    const answer = text("Name", first);
    first.input.end("Ada\n");
    await expect(answer).resolves.toBe("Ada");

    const second = promptIO();
    const defaultAnswer = text("Name", { ...second, default: "Grace" });
    second.input.end("\n");
    await expect(defaultAnswer).resolves.toBe("Grace");
  });

  it("retries values rejected by the validator", async () => {
    const io = promptIO();
    const answer = text("Age", {
      ...io,
      validate: (value) => (value === "42" ? undefined : "enter 42"),
    });
    io.input.end("x\n42\n");
    await expect(answer).resolves.toBe("42");
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(io.written()).toContain("enter 42");
  });

  it("keeps buffered lines for the next prompt on the same stream", async () => {
    const io = promptIO();
    io.input.end("Ada\nLondon\n");

    await expect(text("Name", io)).resolves.toBe("Ada");
    await expect(text("City", io)).resolves.toBe("London");
    await expect(text("Extra", io)).rejects.toBeInstanceOf(PromptCancelledError);
  });
});

describe("confirm prompt", () => {
  it.each([
    ["y\n", true],
    ["YES\n", true],
    ["n\n", false],
    ["\n", false],
  ] as const)("parses %j as %s", async (input, expected) => {
    const io = promptIO();
    const answer = confirm("Continue?", io);
    io.input.end(input);
    await expect(answer).resolves.toBe(expected);
  });

  it("retries invalid answers and supports a true default", async () => {
    const io = promptIO();
    const answer = confirm("Continue?", { ...io, default: true });
    io.input.end("maybe\n\n");
    await expect(answer).resolves.toBe(true);
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(io.written()).toContain("Please answer yes or no.");
  });
});

describe("select prompt", () => {
  it("returns the selected literal and retries invalid choices", async () => {
    const io = promptIO();
    const answer = select("Mode", ["fast", "safe"] as const, io);
    io.input.end("8\n2\n");
    await expect(answer).resolves.toBe("safe");
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(io.written()).toContain("Choose a number from 1 to 2.");
  });

  it("rejects disabled numbers in the fallback", async () => {
    const io = promptIO();
    const answer = select("Mode", ["fast", "safe"] as const, { ...io, disabled: ["fast"] });
    io.input.end("1\n2\n");
    await expect(answer).resolves.toBe("safe");
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(io.written()).toContain("Choice 1 is disabled.");
  });

  it("rejects an empty choice list", async () => {
    await expect(select("Mode", [], promptIO())).rejects.toThrow(RangeError);
  });
});

describe("checkbox prompt", () => {
  it("returns every selected literal in choice order", async () => {
    const io = promptIO();
    const answer = checkbox("Tags", ["a", "b", "c"] as const, io);
    io.input.end("3,1 3\n");
    await expect(answer).resolves.toEqual(["a", "c"]);
  });

  it("uses 1-based defaults on empty input", async () => {
    const io = promptIO();
    const answer = checkbox("Tags", ["a", "b"] as const, { ...io, defaults: [2] });
    io.input.end("\n");
    await expect(answer).resolves.toEqual(["b"]);
  });

  it("de-duplicates and sorts defaults on empty input", async () => {
    const repeated = promptIO();
    const answer = checkbox("Tags", ["a", "b"] as const, { ...repeated, defaults: [2, 2] });
    repeated.input.end("\n");
    await expect(answer).resolves.toEqual(["b"]);

    const reversed = promptIO();
    const ordered = checkbox("Tags", ["a", "b"] as const, { ...reversed, defaults: [2, 1] });
    reversed.input.end("\n");
    await expect(ordered).resolves.toEqual(["a", "b"]);
  });

  it("retries out-of-range input", async () => {
    const io = promptIO();
    const answer = checkbox("Tags", ["a", "b"] as const, io);
    io.input.end("9\n2\n");
    await expect(answer).resolves.toEqual(["b"]);
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(io.written()).toContain("Choose numbers from 1 to 2");
  });

  it("enforces min and max", async () => {
    const io = promptIO();
    const answer = checkbox("Tags", ["a", "b", "c"] as const, { ...io, min: 2, max: 2 });
    io.input.end("1\n1 2 3\n1 3\n");
    await expect(answer).resolves.toEqual(["a", "c"]);
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(io.written()).toContain("Choose at least 2.");
    expect(io.written()).toContain("Choose at most 2.");
  });

  it("retries values rejected by the validator", async () => {
    const io = promptIO();
    const answer = checkbox("Tags", ["a", "b"] as const, {
      ...io,
      validate: (values) => (values.includes("b") ? undefined : "pick b"),
    });
    io.input.end("1\n2\n");
    await expect(answer).resolves.toEqual(["b"]);
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(io.written()).toContain("pick b");
  });

  it("rejects an empty choice list", async () => {
    await expect(checkbox("Tags", [], promptIO())).rejects.toThrow(RangeError);
  });

  it("rejects an out-of-range default", async () => {
    await expect(checkbox("Tags", ["a"], { ...promptIO(), defaults: [2] })).rejects.toThrow(
      RangeError,
    );
  });
});

describe("number prompt", () => {
  it("returns a number and retries non-numeric input", async () => {
    const io = promptIO();
    const answer = number("Age", io);
    io.input.end("x\n42\n");
    await expect(answer).resolves.toBe(42);
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(io.written()).toContain("Please enter a number.");
  });

  it("uses the default for empty input", async () => {
    const io = promptIO();
    const answer = number("Age", { ...io, default: 7 });
    io.input.end("\n");
    await expect(answer).resolves.toBe(7);
  });

  it("checks the default against min/max and the validator", async () => {
    const io = promptIO();
    const answer = number("Age", { ...io, default: 999, min: 1, max: 10 });
    io.input.end("\n5\n");
    await expect(answer).resolves.toBe(5);
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(io.written()).toContain("less than or equal to 10");
  });

  it("retries values outside min/max", async () => {
    const io = promptIO();
    const answer = number("Age", { ...io, min: 1, max: 10 });
    io.input.end("0\n11\n5\n");
    await expect(answer).resolves.toBe(5);
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(io.written()).toContain("greater than or equal to 1");
    expect(io.written()).toContain("less than or equal to 10");
  });

  it("rejects fractions unless integer is false", async () => {
    const io = promptIO();
    const answer = number("Ratio", { ...io, integer: false });
    io.input.end("3.5\n");
    await expect(answer).resolves.toBe(3.5);

    const retry = promptIO();
    const integer = number("Count", retry);
    retry.input.end("3.5\n2\n");
    await expect(integer).resolves.toBe(2);
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(retry.written()).toContain("Please enter an integer.");
  });

  it("retries values rejected by the validator", async () => {
    const io = promptIO();
    const answer = number("Even", {
      ...io,
      validate: (value) => (value % 2 === 0 ? undefined : "enter an even number"),
    });
    io.input.end("3\n4\n");
    await expect(answer).resolves.toBe(4);
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(io.written()).toContain("enter an even number");
  });
});

describe("password prompt", () => {
  it("reads a plain line when the input is not a TTY", async () => {
    const io = promptIO();
    const answer = password("Secret", io);
    io.input.end("hunter2\n");
    await expect(answer).resolves.toBe("hunter2");
  });

  it("retries values rejected by the validator", async () => {
    const io = promptIO();
    const answer = password("Secret", {
      ...io,
      validate: (value) => (value.length >= 8 ? undefined : "too short"),
    });
    io.input.end("short\nlongenough\n");
    await expect(answer).resolves.toBe("longenough");
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(io.written()).toContain("too short");
  });

  it("masks TTY input, handles backspace and restores raw mode", async () => {
    const io = ttyIO();
    const answer = password("Secret", io);
    io.input.write("ab\x7fc\r");
    await expect(answer).resolves.toBe("ac");
    expect(io.written()).toBe("Secret**\b \b*\n");
    expect(io.modes).toEqual([true, false]);
  });

  it("erases one code point on backspace", async () => {
    const io = ttyIO();
    const answer = password("Secret", io);
    io.input.write("😀\x7fa\r");
    await expect(answer).resolves.toBe("a");
    expect(io.written()).toBe("Secret*\b \b*\n");
  });

  it("uses a custom mask", async () => {
    const io = ttyIO();
    const answer = password("Secret", { ...io, mask: "#" });
    io.input.write("hi\r");
    await expect(answer).resolves.toBe("hi");
    expect(io.written()).toBe("Secret##\n");
  });

  it("cancels on Ctrl-C in a TTY", async () => {
    const io = ttyIO();
    const answer = password("Secret", io);
    io.input.write("\x03");
    await expect(answer).rejects.toBeInstanceOf(PromptCancelledError);
    expect(io.modes).toEqual([true, false]);
  });
});

describe("cancellation", () => {
  it("turns end-of-input into PromptCancelledError", async () => {
    const io = promptIO();
    const answer = confirm("Continue?", io);
    io.input.end();
    await expect(answer).rejects.toBeInstanceOf(PromptCancelledError);
  });
});

describe("interactive prompts", () => {

  it("navigates select with the arrow keys", async () => {
    const io = interactiveIO();
    const answer = select("Pick", ["a", "b", "c"] as const, io);
    io.input.write("\u001b[B");
    io.input.write("\r");
    await expect(answer).resolves.toBe("b");
    expect(io.modes).toEqual([true, false]);
  });

  it("combines an escape sequence split across chunks", async () => {
    const io = interactiveIO();
    const answer = select("Pick", ["a", "b"] as const, io);
    io.input.write("\u001b");
    io.input.write("[B");
    io.input.write("\r");
    await expect(answer).resolves.toBe("b");
  });

  it("still treats a lone escape as cancel", async () => {
    const io = interactiveIO();
    const answer = select("Pick", ["a", "b"] as const, io);
    io.input.write("\u001b");
    await expect(answer).rejects.toBeInstanceOf(PromptCancelledError);
  });

  it("restores the raw mode the input already had", async () => {
    const io = interactiveIO();
    io.input.isRaw = true;
    const answer = select("Pick", ["a", "b"] as const, io);
    io.input.write("\r");
    await expect(answer).resolves.toBe("a");
    expect(io.modes).toEqual([true, true]);
  });

  it("consumes extended escape sequences without leaking their parameters", async () => {
    const io = interactiveIO();
    const answer = autocomplete("Pick", ["alpha"] as const, io);
    io.input.write("\u001b[1;5A");
    io.input.write("\r");
    await expect(answer).resolves.toBe("alpha");
  });

  it("toggles checkbox entries with space", async () => {
    const io = interactiveIO();
    const answer = checkbox("Pick", ["a", "b", "c"] as const, io);
    io.input.write(" ");
    io.input.write("\u001b[B");
    io.input.write(" ");
    io.input.write("\r");
    await expect(answer).resolves.toEqual(["a", "b"]);
  });

  it("decodes a multi-byte character split across chunks", async () => {
    const io = interactiveIO();
    const answer = autocomplete("Pick", ["x"] as const, { ...io, allowCustom: true });
    const bytes = Buffer.from("あ\r");
    io.input.write(bytes.subarray(0, 1));
    io.input.write(bytes.subarray(1));
    await expect(answer).resolves.toBe("あ");
  });

  it("filters autocomplete suggestions", async () => {
    const io = interactiveIO();
    const answer = autocomplete("Pick", ["alpha", "beta", "bravo"] as const, io);
    io.input.write("b");
    io.input.write("\r");
    await expect(answer).resolves.toBe("beta");
  });

  it("accepts spaces and completes with tab in autocomplete", async () => {
    const spaced = interactiveIO();
    const answer = autocomplete("Pick", ["foo bar"] as const, spaced);
    spaced.input.write("foo bar\r");
    await expect(answer).resolves.toBe("foo bar");

    const completed = interactiveIO();
    const tabbed = autocomplete("Pick", ["alpha", "beta"] as const, completed);
    completed.input.write("b\t\r");
    await expect(tabbed).resolves.toBe("beta");
  });

  it("keeps the line reader open while another prompt waits", async () => {
    const io = promptIO();
    const first = text("A", io);
    const second = text("B", io);
    io.input.write("one\n");
    await expect(first).resolves.toBe("one");
    io.input.write("two\n");
    await expect(second).resolves.toBe("two");
    io.input.end();
  });

  it("prefers an exact autocomplete answer over a longer prefix match", async () => {
    const io = promptIO();
    const answer = autocomplete("Pick", ["development", "dev"] as const, io);
    io.input.end("dev\n");
    await expect(answer).resolves.toBe("dev");
  });

  it("reads multiline input until the terminator", async () => {
    const io = promptIO();
    const answer = multiline("Body", io);
    io.input.end("a\nb\n.\n");
    await expect(answer).resolves.toBe("a\nb");
  });

  it("parses years below 100 without the Date century offset", async () => {
    const io = promptIO();
    const answer = date("When", io);
    io.input.end("0050-01-01\n");
    const value = await answer;
    expect(value.getFullYear()).toBe(50);
    expect(value.getMonth()).toBe(0);
    expect(value.getDate()).toBe(1);
  });

  it("retries an impossible date", async () => {
    const io = promptIO();
    const answer = date("When", io);
    io.input.end("2024-02-30\n2024-02-29\n");
    await expect(answer).resolves.toEqual(new Date(2024, 1, 29));
  });
});

describe("confirm on a terminal", () => {
  it("answers from a single key", async () => {
    const io = interactiveIO();
    const answer = confirm("Continue?", io);
    io.input.write("y");
    await expect(answer).resolves.toBe(true);
    expect(io.written()).toContain("Continue? yes");
  });

  it("uses the default on Enter and rejects other keys", async () => {
    const io = interactiveIO();
    const answer = confirm("Continue?", { ...io, default: true });
    io.input.write("x");
    io.input.write("\r");
    await expect(answer).resolves.toBe(true);
  });

  it("cancels on Escape", async () => {
    const io = interactiveIO();
    const answer = confirm("Continue?", io);
    io.input.write("\u001b");
    await expect(answer).rejects.toBeInstanceOf(PromptCancelledError);
    expect(io.written()).toContain("(cancelled)");
  });
});

describe("select on a terminal", () => {
  it("starts on the initial choice", async () => {
    const io = interactiveIO();
    const answer = select("Pick", ["a", "b", "c"] as const, { ...io, initial: "b" });
    io.input.write("\r");
    await expect(answer).resolves.toBe("b");
  });

  it("skips disabled choices while wrapping", async () => {
    const io = interactiveIO();
    const answer = select("Pick", ["a", "b", "c"] as const, { ...io, disabled: ["c"] });
    io.input.write("\u001b[B");
    io.input.write("\u001b[B");
    io.input.write("\r");
    await expect(answer).resolves.toBe("a");
  });

  it("stops at the end when loop is false", async () => {
    const io = interactiveIO();
    const answer = select("Pick", ["a", "b", "c"] as const, {
      ...io,
      initial: "b",
      disabled: ["c"],
      loop: false,
    });
    io.input.write("\u001b[B");
    io.input.write("\r");
    await expect(answer).resolves.toBe("b");
  });

  it("supports vim keys, Home and End", async () => {
    const io = interactiveIO();
    const answer = select("Pick", ["a", "b", "c"] as const, io);
    io.input.write("G");
    io.input.write("g");
    io.input.write("j");
    io.input.write("\u001b[F");
    io.input.write("\u001b[H");
    io.input.write("\r");
    await expect(answer).resolves.toBe("a");
  });

  it("pages with PageUp and PageDown", async () => {
    const io = interactiveIO();
    const answer = select("Pick", ["a", "b", "c", "d", "e", "f"] as const, { ...io, limit: 2 });
    io.input.write("\u001b[F");
    io.input.write("\u001b[5~");
    io.input.write("\r");
    await expect(answer).resolves.toBe("d");
  });

  it("scrolls a long list and keeps the selection visible", async () => {
    const io = interactiveIO();
    const answer = select("Pick", ["a1", "a2", "a3", "a4", "a5"] as const, { ...io, limit: 2 });
    io.input.write("\u001b[B");
    io.input.write("\u001b[B");
    io.input.write("\r");
    await expect(answer).resolves.toBe("a3");
    expect(io.written()).toContain("… 3 more");
  });

  it("counts wrapped rows when clearing", async () => {
    const io = interactiveIO(5);
    const answer = select("M", ["abcdefgh", "b"] as const, io);
    io.input.write("\u001b[B");
    io.input.write("\r");
    await expect(answer).resolves.toBe("b");
    expect(io.written()).toContain("\u001b[5A");
  });

  it("cancels on q, Escape and Ctrl-D", async () => {
    for (const key of ["q", "\u001b", "\u0004"]) {
      const io = interactiveIO();
      const answer = select("Pick", ["a"] as const, io);
      io.input.write(key);
      await expect(answer).rejects.toBeInstanceOf(PromptCancelledError);
    }
  });

  it("rejects bad initial and limit values", async () => {
    await expect(
      select("Pick", ["a"] as const, { ...interactiveIO(), initial: "b" }),
    ).rejects.toThrow(RangeError);
    await expect(select("Pick", ["a"] as const, { ...interactiveIO(), limit: 0 })).rejects.toThrow(
      RangeError,
    );
  });
});

describe("checkbox on a terminal", () => {
  it("skips disabled choices when navigating", async () => {
    const io = interactiveIO();
    const answer = checkbox("Tags", ["a", "b"] as const, { ...io, disabled: ["b"] });
    io.input.write("\u001b[B");
    io.input.write(" ");
    io.input.write("\r");
    await expect(answer).resolves.toEqual(["a"]);
  });

  it("toggles every enabled choice with a", async () => {
    const io = interactiveIO();
    const answer = checkbox("Tags", ["a", "b", "c"] as const, { ...io, disabled: ["c"] });
    io.input.write("a");
    io.input.write("\r");
    await expect(answer).resolves.toEqual(["a", "b"]);
  });

  it("rejects a disabled default", async () => {
    await expect(
      checkbox("Tags", ["a", "b"] as const, { ...interactiveIO(), disabled: ["b"], defaults: [2] }),
    ).rejects.toThrow(RangeError);
  });
});

describe("autocomplete editing on a terminal", () => {
  it("moves the cursor and deletes inside the query", async () => {
    const io = interactiveIO();
    const answer = autocomplete("Pick", ["beta", "beam"] as const, io);
    io.input.write("beta");
    io.input.write("\u001b[D");
    io.input.write("\u007f");
    io.input.write("\r");
    await expect(answer).resolves.toBe("beam");
  });

  it("deletes forward with the Delete key", async () => {
    const io = interactiveIO();
    const answer = autocomplete("Pick", ["bca"] as const, io);
    io.input.write("abc");
    io.input.write("\u001b[H");
    io.input.write("\u001b[3~");
    io.input.write("\r");
    await expect(answer).resolves.toBe("bca");
  });

  it("clears to the start with Ctrl-U and deletes a word with Ctrl-W", async () => {
    const cleared = interactiveIO();
    const first = autocomplete("Pick", ["beta"] as const, cleared);
    cleared.input.write("foo");
    cleared.input.write("\u0015");
    cleared.input.write("bet");
    cleared.input.write("\r");
    await expect(first).resolves.toBe("beta");

    const word = interactiveIO();
    const second = autocomplete("Pick", ["foo bar"] as const, word);
    word.input.write("foo bar");
    word.input.write("\u0017");
    word.input.write("b");
    word.input.write("\r");
    await expect(second).resolves.toBe("foo bar");
  });

  it("matches substrings when asked", async () => {
    const io = interactiveIO();
    const answer = autocomplete("Pick", ["alpha", "beta"] as const, { ...io, match: "substring" });
    io.input.write("ph");
    io.input.write("\r");
    await expect(answer).resolves.toBe("alpha");
  });
});

describe("password editing on a terminal", () => {
  it("ignores escape sequences instead of masking them", async () => {
    const io = ttyIO();
    const answer = password("Secret", io);
    io.input.write("\u001b[Ahi\r");
    await expect(answer).resolves.toBe("hi");
    expect(io.written()).toBe("Secret**\n");
  });

  it("erases everything with Ctrl-U", async () => {
    const io = ttyIO();
    const answer = password("Secret", io);
    io.input.write("ab\u0015cd\r");
    await expect(answer).resolves.toBe("cd");
    expect(io.written()).toBe("Secret**\b \b\b \b**\n");
  });
});

describe("number prompt formats", () => {
  it("rejects hex literals and Infinity", async () => {
    const io = promptIO();
    const answer = number("Age", io);
    io.input.end("0x10\nInfinity\n5\n");
    await expect(answer).resolves.toBe(5);
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(io.written().match(/Please enter a number\./g)).toHaveLength(2);
  });
});
