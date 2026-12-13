import { PassThrough } from "node:stream";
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

const promptIO = () => {
  const input = new PassThrough();
  const output = new PassThrough();
  let written = "";
  output.on("data", (chunk: Buffer) => {
    written += chunk.toString();
  });
  return { input, output, written: () => written };
};

const ttyIO = () => {
  const input = new PassThrough() as PassThrough & {
    isTTY?: boolean;
    isRaw?: boolean;
    setRawMode?: (mode: boolean) => void;
  };
  const modes: boolean[] = [];
  input.isTTY = true;
  input.setRawMode = (mode) => {
    modes.push(mode);
    input.isRaw = mode;
  };
  const output = new PassThrough();
  let written = "";
  output.on("data", (chunk: Buffer) => {
    written += chunk.toString();
  });
  return { input, output, modes, written: () => written };
};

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
  const interactiveIO = () => {
    const io = ttyIO();
    (io.output as PassThrough & { isTTY?: boolean }).isTTY = true;
    return io;
  };

  it("navigates select with the arrow keys", async () => {
    const io = interactiveIO();
    const answer = select("Pick", ["a", "b", "c"] as const, io);
    io.input.write("\u001b[B");
    io.input.write("\r");
    await expect(answer).resolves.toBe("b");
    expect(io.modes).toEqual([true, false]);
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

  it("filters autocomplete suggestions", async () => {
    const io = interactiveIO();
    const answer = autocomplete("Pick", ["alpha", "beta", "bravo"] as const, io);
    io.input.write("b");
    io.input.write("\r");
    await expect(answer).resolves.toBe("beta");
  });

  it("reads multiline input until the terminator", async () => {
    const io = promptIO();
    const answer = multiline("Body", io);
    io.input.end("a\nb\n.\n");
    await expect(answer).resolves.toBe("a\nb");
  });

  it("retries an impossible date", async () => {
    const io = promptIO();
    const answer = date("When", io);
    io.input.end("2024-02-30\n2024-02-29\n");
    await expect(answer).resolves.toEqual(new Date(2024, 1, 29));
  });
});
