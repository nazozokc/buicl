/** Fake TTY streams for the interactive chat loop tests. */

import { PassThrough } from "node:stream";

/** Input that looks like a raw-mode TTY; `modes` records raw toggles. */
export const ttyIO = () => {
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
  const output = new PassThrough() as PassThrough & { isTTY?: boolean; columns?: number };
  output.isTTY = true;
  output.columns = 80;
  let written = "";
  output.on("data", (chunk: Buffer) => {
    written += chunk.toString();
  });
  return { input, output, modes, written: () => written };
};

/** Wait for microtasks and short timers (turn finalization + composer draw). */
export const settle = (ms = 20): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
