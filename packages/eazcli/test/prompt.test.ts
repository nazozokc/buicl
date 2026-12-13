import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { confirm, PromptCancelledError, select, text } from "../src/prompt.ts";

const promptIO = () => {
  const input = new PassThrough();
  const output = new PassThrough();
  let written = "";
  output.on("data", (chunk: Buffer) => {
    written += chunk.toString();
  });
  return { input, output, written: () => written };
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

describe("cancellation", () => {
  it("turns end-of-input into PromptCancelledError", async () => {
    const io = promptIO();
    const answer = confirm("Continue?", io);
    io.input.end();
    await expect(answer).rejects.toBeInstanceOf(PromptCancelledError);
  });
});
