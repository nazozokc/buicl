/**
 * Support surface for the full build's renderers (`completion`, `manpage`).
 *
 * Not re-exported by `@buicl/full` or `@buicl/mini`: it exists so the renderer
 * packages can reach the compiled tree without widening the public API.
 */

export type { CliExtensions } from "./cli.ts";
export { createCli } from "./cli.ts";
export type { CompiledCli, CompiledNode, PositionalEntry } from "./compile.ts";
export {
  HELP_COMMAND_DESCRIPTION,
  hasImplicitHelp,
  isOptionalPositional,
  optionEntries,
  visibleChildren,
} from "./describe.ts";
export type { RunExtensions } from "./run.ts";
export { createPainter } from "./style.ts";
export type { CapturedIO } from "./testing.ts";
export { captureIO } from "./testing.ts";
export { kebab } from "./util.ts";
