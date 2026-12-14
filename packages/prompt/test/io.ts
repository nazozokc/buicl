/** Shared fake streams for prompt tests. */

import { PassThrough } from "node:stream";

/** Non-TTY streams; `written` collects everything sent to the output. */
export const promptIO = () => {
  const input = new PassThrough();
  const output = new PassThrough();
  let written = "";
  output.on("data", (chunk: Buffer) => {
    written += chunk.toString();
  });
  return { input, output, written: () => written };
};

/** Input that looks like a raw-mode TTY; `modes` records raw-mode changes. */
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
  const output = new PassThrough();
  let written = "";
  output.on("data", (chunk: Buffer) => {
    written += chunk.toString();
  });
  return { input, output, modes, written: () => written };
};

/** Both streams report TTY, so interactive prompts run. `columns` sets the width. */
export const interactiveIO = (columns?: number) => {
  const io = ttyIO();
  const output = io.output as PassThrough & { isTTY?: boolean; columns?: number };
  output.isTTY = true;
  if (columns !== undefined) output.columns = columns;
  return io;
};
