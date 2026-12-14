import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { editor } from "../src/index.ts";
import { promptIO } from "./io.ts";

const directories: string[] = [];

/** A fake editor command running `body` in Node, quoted for the command parser. */
const fakeEditor = async (body: string): Promise<string> => {
  const directory = await mkdtemp(join(tmpdir(), "buicl-editor-test-"));
  directories.push(directory);
  const file = join(directory, "fake-editor.mjs");
  await writeFile(
    file,
    `import { appendFileSync, readFileSync, writeFileSync } from "node:fs";\nconst file = process.argv[2];\n${body}\n`,
  );
  return `"${process.execPath}" "${file}"`;
};

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe("editor prompt", () => {
  it("returns the edited file without its trailing newline", async () => {
    const command = await fakeEditor('writeFileSync(file, "hello\\n");');
    const answer = editor("Body", { ...promptIO(), command });
    await expect(answer).resolves.toBe("hello");
  });

  it("starts the editor with the default buffer", async () => {
    const command = await fakeEditor(
      'writeFileSync(file, `${readFileSync(file, "utf8")}-edited\\n`);',
    );
    const answer = editor("Body", { ...promptIO(), command, default: "base" });
    await expect(answer).resolves.toBe("base-edited");
  });

  it("reopens the editor when the validator rejects the content", async () => {
    const command = await fakeEditor('writeFileSync(file, `${readFileSync(file, "utf8")}x`);');
    const io = promptIO();
    let calls = 0;
    const answer = editor("Body", {
      ...io,
      command,
      validate: () => (calls++ === 0 ? "add more" : undefined),
    });
    await expect(answer).resolves.toBe("xx");
    expect(calls).toBe(2);
    expect(io.written()).toContain("add more");
  });

  it("falls back to multiline without an editor", async () => {
    vi.stubEnv("VISUAL", "");
    vi.stubEnv("EDITOR", "");
    const io = promptIO();
    const answer = editor("Body", { ...io, command: "" });
    io.input.end("a\nb\n.\n");
    await expect(answer).resolves.toBe("a\nb");
  });

  it("uses $EDITOR when no command is given", async () => {
    const command = await fakeEditor('writeFileSync(file, "from env\\n");');
    vi.stubEnv("VISUAL", "");
    vi.stubEnv("EDITOR", command);
    const answer = editor("Body", promptIO());
    await expect(answer).resolves.toBe("from env");
  });
});
