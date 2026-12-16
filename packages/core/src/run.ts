/**
 * The shell around the pure parts: run one invocation, report, return a code.
 *
 * Nothing here calls `process.exit`; the exit code is the return value, which
 * keeps every test on the happy path free of mocks.
 */

import type { CompiledCli } from "./compile.ts";
import { exitCodeOf, UsageError } from "./errors.ts";
import { renderHelp } from "./help.ts";
import { createIO } from "./io.ts";
import { resolvePath } from "./parse/intent.ts";
import type { ParseResult } from "./parse/resolve.ts";
import { parseArgv } from "./parse/resolve.ts";
import { tokenize } from "./parse/tokenize.ts";
import type { ParsedInvocation, ParseHooks } from "./plugin.ts";
import { createPainter } from "./style.ts";
import type {
  Args,
  ManpageOptions,
  RunContext,
  RunOptions,
  RunOutcome,
  Shell,
  Values,
} from "./types.ts";
import { sanitize } from "./util.ts";

/**
 * Renderers `run` can hand to commands.
 *
 * `completion` is optional so the core stays free of the renderer: `@buicl/full`
 * passes it, `@buicl/mini` does not.
 */
export interface RunExtensions {
  readonly completion?: (cli: CompiledCli, shell: Shell) => string;
  readonly manpage?: (cli: CompiledCli, options: ManpageOptions) => string;
  /** Argument-level hooks composed from plugins, applied around parsing. */
  readonly parseHooks?: ParseHooks;
}

/** The public view of a parse result, handed to `afterParse` hooks. */
const toParsedInvocation = (parsed: ParseResult): ParsedInvocation => ({
  path: parsed.path,
  values: parsed.values,
  positionals: parsed.positionals,
  rest: parsed.rest,
  passthrough: parsed.passthrough,
  help: parsed.help,
  version: parsed.version,
  deprecations: parsed.deprecations,
});

/**
 * Run `argv` against a compiled CLI.
 *
 * @param cli - The compiled CLI.
 * @param argv - Arguments, without the runtime and script name.
 * @param options - IO overrides.
 * @param extensions - Renderers to expose on the run context.
 */
export const runCli = async (
  cli: CompiledCli,
  argv: readonly string[],
  options: RunOptions = {},
  extensions: RunExtensions = {},
): Promise<number> => {
  const io = createIO(options.io ?? {});
  const painter = createPainter(io.color);
  const parseHooks = extensions.parseHooks;

  const printHelp = (path: readonly string[]): void => {
    io.stdout(`${renderHelp(cli, path, painter, io.columns)}\n`);
  };

  /** The default error report, shared by pre-parse and parse/run failures. */
  const report = async (error: unknown): Promise<number> => {
    const handled = await cli.hooks.onError?.(error, io);
    if (handled !== undefined) return handled;

    const message = sanitize(error instanceof Error ? error.message : String(error));
    io.stderr(`${painter.red("✗")} ${message}\n`);

    if (error instanceof UsageError) {
      io.stderr(
        `${painter.dim(sanitize(error.hint ?? cli.messages.usageHint(cli.name)))}\n`,
      );
    }

    return exitCodeOf(error);
  };

  let effectiveArgv: readonly string[];
  try {
    effectiveArgv =
      parseHooks?.beforeParse === undefined ? argv : await parseHooks.beforeParse(argv, io);
  } catch (error) {
    // The completion protocol must never fail the shell, not even from a hook.
    if (argv[0] === "__complete") return 0;
    return report(error);
  }

  // `__complete` is the protocol the generated shell scripts call back into.
  // Completion is best-effort: it must never print an error or fail the shell.
  if (effectiveArgv[0] === "__complete") {
    const words = effectiveArgv.slice(1);
    const current = words[words.length - 1] ?? "";
    try {
      const path = resolvePath(cli, tokenize(words.slice(0, -1)));
      const candidates =
        cli.complete === undefined ? [] : await cli.complete({ words, current, path });
      for (const candidate of candidates) io.stdout(`${candidate}\n`);
    } catch {
      // Swallowed on purpose.
    }
    return 0;
  }

  try {
    // `help <command>` is a routing shortcut, not a command the tree owns.
    // Only the names before the first option form the path: a later bare word
    // is an option's value, not a command.
    if (effectiveArgv[0] === "help" && !cli.children.has("help")) {
      const target: string[] = [];
      for (const token of effectiveArgv.slice(1)) {
        if (token === "--" || token.startsWith("-")) break;
        target.push(token);
      }
      printHelp(target);
      return 0;
    }

    let parsed = parseArgv(cli, effectiveArgv, io.env);

    if (parseHooks?.afterParse !== undefined) {
      const replaced = await parseHooks.afterParse(toParsedInvocation(parsed), io);
      // `node` and `helpPath` stay the parser's: a plugin may rewrite what the
      // invocation carries, not which command it resolved to.
      parsed = {
        ...parsed,
        path: replaced.path,
        values: { ...replaced.values },
        positionals: replaced.positionals,
        rest: replaced.rest,
        passthrough: replaced.passthrough,
        help: replaced.help,
        version: replaced.version,
        deprecations: replaced.deprecations,
      };
    }

    if (parsed.help) {
      printHelp(parsed.helpPath ?? parsed.path);
      return 0;
    }

    if (parsed.version) {
      io.stdout(`${cli.version ?? ""}\n`);
      return 0;
    }

    for (const warning of parsed.deprecations) {
      io.stderr(`${painter.yellow("warning:")} ${sanitize(warning)}\n`);
    }

    const run = parsed.node.run;
    if (run === undefined) {
      // A group, or the root: the invocation is incomplete, so the help goes to
      // stderr where a script will notice it.
      io.stderr(`${renderHelp(cli, parsed.path, painter)}\n`);
      return 1;
    }

    const renderCompletion = extensions.completion;
    const renderManpage = extensions.manpage;
    const context: RunContext = {
      values: parsed.values as Values<Args>,
      positionals: parsed.positionals,
      rest: parsed.rest,
      passthrough: parsed.passthrough,
      path: parsed.path,
      io,
      cli: {
        name: cli.name,
        ...(cli.version === undefined ? {} : { version: cli.version }),
        ...(cli.description === undefined ? {} : { description: cli.description }),
      },
      ...(renderCompletion === undefined
        ? {}
        : { completion: (shell: Shell) => renderCompletion(cli, shell) }),
      ...(renderManpage === undefined
        ? {}
        : { manpage: (manpageOptions: ManpageOptions = {}) => renderManpage(cli, manpageOptions) }),
    };

    await cli.hooks.beforeRun?.(context);
    let outcome: RunOutcome = {};
    try {
      const result = await run(context);
      outcome = { result };
      return typeof result === "number" ? result : 0;
    } catch (error) {
      outcome = { error };
      throw error;
    } finally {
      // `afterRun` is the cleanup counterpart of `beforeRun`, so it runs even
      // when the command itself throws, with the outcome it threw for.
      await cli.hooks.afterRun?.(context, outcome);
    }
  } catch (error) {
    return report(error);
  }
};
