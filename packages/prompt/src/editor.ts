/** External-editor input: edit a temporary file in $VISUAL/$EDITOR, or fall back to multiline. */

import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { multiline, type MultilineOptions } from "./line.ts";
import type { PromptOptions } from "./reader.ts";

export interface EditorOptions extends PromptOptions {
  /** Editor command, split like a shell line. Defaults to `$VISUAL`, then `$EDITOR`. */
  readonly command?: string;
  /** Initial buffer. */
  readonly default?: string;
  /** Temporary file suffix. Defaults to `.txt`. */
  readonly extension?: string;
  /** Terminator for the multiline fallback. Defaults to `.`. */
  readonly end?: string;
  /** Return an error message to reject the value and open the editor again. */
  readonly validate?: (value: string) => string | undefined | Promise<string | undefined>;
}

/** Split a command line into arguments, honouring single and double quotes. */
const splitCommand = (command: string): string[] => {
  const parts: string[] = [];
  let current = "";
  let quote: string | undefined;
  let started = false;

  for (const char of command) {
    if (quote !== undefined) {
      if (char === quote) quote = undefined;
      else current += char;
    } else if (char === '"' || char === "'") {
      quote = char;
      started = true;
    } else if (/\s/.test(char)) {
      if (started) {
        parts.push(current);
        current = "";
        started = false;
      }
    } else {
      current += char;
      started = true;
    }
  }
  if (started) parts.push(current);
  return parts;
};

/** Editors end the file with a newline; the prompt value should not keep it. */
const stripTrailingNewline = (value: string): string => value.replace(/\r?\n$/, "");

/** Run the editor on `file` with the terminal inherited. */
const runEditor = (command: string, file: string): Promise<void> =>
  new Promise((resolve, reject) => {
    const [program, ...args] = splitCommand(command);
    if (program === undefined) {
      reject(new Error("editor command is empty"));
      return;
    }
    const child = spawn(program, [...args, file], { stdio: "inherit" });
    child.on("error", reject);
    child.on("close", (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`editor exited with ${signal ?? `code ${code}`}`));
    });
  });

/** Multiline fallback for when no editor is configured. */
const multilineFallback = (message: string, options: EditorOptions): Promise<string> => {
  const fallback: MultilineOptions = {
    ...(options.input === undefined ? {} : { input: options.input }),
    ...(options.output === undefined ? {} : { output: options.output }),
    ...(options.default === undefined ? {} : { default: options.default }),
    ...(options.end === undefined ? {} : { end: options.end }),
  };
  return multiline(message, fallback);
};

/**
 * Read text through `$VISUAL` / `$EDITOR` (or `options.command`).
 *
 * Without an editor the prompt falls back to `multiline`. Invalid values
 * returned by `validate` reopen the editor with the rejected content.
 */
export const editor = async (message: string, options: EditorOptions = {}): Promise<string> => {
  const command = [options.command, process.env.VISUAL, process.env.EDITOR].find(
    (value) => value !== undefined && value.trim() !== "",
  );
  if (command === undefined) return multilineFallback(message, options);

  const extension = options.extension ?? ".txt";
  const directory = await mkdtemp(join(tmpdir(), "buicl-editor-"));
  const file = join(directory, `buffer${extension}`);
  let content = options.default ?? "";

  try {
    for (;;) {
      await writeFile(file, content);
      await runEditor(command, file);
      content = stripTrailingNewline(await readFile(file, "utf8"));
      const problem = await options.validate?.(content);
      if (problem === undefined) return content;
      (options.output ?? process.stdout).write(`${problem}\n`);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
};
