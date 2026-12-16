/**
 * Plugins: declaration contributions plus argument-level hooks.
 *
 * A plugin is a plain object the CLI author assembles into an array. Nothing is
 * loaded dynamically, so the core still never touches the filesystem.
 */

import type { Messages } from "./messages.ts";
import type {
  Args,
  CliConfig,
  CommandMap,
  CompletionProvider,
  Hooks,
  IO,
  ManpageOptions,
} from "./types.ts";

/** The view of one parse that plugins may inspect and replace. */
export interface ParsedInvocation {
  /**
   * Resolved command path; empty for the root.
   *
   * This is presentation metadata: replacing it changes what `RunContext.path`
   * reports, not which command runs.
   */
  readonly path: readonly string[];
  readonly values: Readonly<Record<string, unknown>>;
  readonly positionals: readonly string[];
  /** Everything after `--`. */
  readonly rest: readonly string[];
  /** Unknown option tokens accepted by a `passthrough` command. */
  readonly passthrough: readonly string[];
  readonly help: boolean;
  readonly version: boolean;
  readonly deprecations: readonly string[];
}

/** One command in the compiled tree, as a plugin sees it. */
export interface PluginCommandInfo {
  /** Path from the root, e.g. `["serve", "status"]`; empty for the root. */
  readonly path: readonly string[];
  readonly description?: string;
  /** Every argument in scope: builtins, inherited, the command's own and globals. */
  readonly args: Args;
}

/** The compiled CLI, projected for plugin validators and renderers. */
export interface PluginCliInfo {
  readonly name: string;
  readonly version?: string;
  readonly description?: string;
  /** CLI-wide options, including plugin-contributed ones. */
  readonly globals: Args;
  /** Every command, root first, in declaration order. */
  readonly commands: readonly PluginCommandInfo[];
  readonly footer: readonly string[];
}

/** Context handed to a plugin's `setup`. */
export interface PluginSetup<G extends Args = Args> {
  /** The declaration as written, before any plugin touches it. */
  readonly config: Readonly<CliConfig<G>>;
  /** This plugin's section of the application settings, if any. */
  readonly settings: unknown;
}

/** What a plugin adds to the declaration at definition time. */
export interface PluginContribution {
  /** Extra global options. A key collision with another table is an error. */
  readonly globals?: Args;
  /**
   * Extra commands. Between plugins a later one wins; the declaration's own
   * command wins over all of them.
   */
  readonly commands?: CommandMap;
  /** Message overrides, merged key by key over the CLI's own. */
  readonly messages?: Partial<Messages>;
  /** Extra footer lines, appended to the CLI's own. */
  readonly footer?: readonly string[];
  /** Completion provider chained after the CLI's own. */
  readonly complete?: CompletionProvider;
  /** Manpage renderer. The last contribution wins over earlier ones. */
  readonly manpage?: (cli: PluginCliInfo, options: ManpageOptions) => string;
  /** Definition-time check of the compiled CLI; throw to reject it. */
  readonly validate?: (cli: PluginCliInfo) => void;
}

/** Lifecycle and argument hooks a plugin contributes to every invocation. */
export interface RuntimeHooks<G extends Args = Args> extends Hooks<G> {
  /** Rewrite `argv` before it is parsed. Return `undefined` to keep it. */
  readonly beforeParse?: (
    argv: readonly string[],
    io: IO,
  ) => readonly string[] | void | Promise<readonly string[] | void>;
  /**
   * Inspect or replace the parse result.
   *
   * The resolved command node and `helpPath` are not part of this view and
   * cannot be changed; every returned field replaces the parsed one. Only the
   * normal parse path calls this: the `help <command>` shortcut and the
   * `__complete` protocol return before parsing.
   */
  readonly afterParse?: (
    invocation: ParsedInvocation,
    io: IO,
  ) => ParsedInvocation | void | Promise<ParsedInvocation | void>;
}

/** A declaration extension plus optional runtime hooks. */
export interface Plugin<G extends Args = Args> {
  /** Unique name; also the key under `pluginSettings`. */
  readonly name: string;
  readonly setup?: (context: PluginSetup<G>) => PluginContribution | void;
  readonly runtime?: RuntimeHooks<G>;
}

/** Composed argument-level hooks, in application order. */
export interface ParseHooks {
  readonly beforeParse?: (argv: readonly string[], io: IO) => Promise<readonly string[]>;
  readonly afterParse?: (invocation: ParsedInvocation, io: IO) => Promise<ParsedInvocation>;
}

/** The result of applying every plugin to a declaration. */
export interface PluginState<G extends Args = Args> {
  /** The declaration with globals, messages, footer, completion and hooks merged. */
  readonly config: CliConfig<G>;
  /** Commands contributed by plugins; the declaration's own commands win. */
  readonly commands: CommandMap;
  readonly parseHooks: ParseHooks;
  /** Definition-time validators, in plugin order. */
  readonly validate: readonly ((cli: PluginCliInfo) => void)[];
  /** Manpage renderer, when a plugin contributed one. */
  readonly manpage?: (cli: PluginCliInfo, options: ManpageOptions) => string;
}

/**
 * Chain completion providers.
 *
 * Candidates keep provider order and are de-duplicated; a provider that throws
 * is skipped so the others still contribute. Completion is best-effort by
 * design, and `run` swallows its errors anyway.
 *
 * @param providers - Providers to query, in order.
 */
export const composeCompletion = (
  providers: readonly CompletionProvider[],
): CompletionProvider =>
  async (context) => {
    const settled = await Promise.allSettled(providers.map(async (provider) => provider(context)));
    const candidates: string[] = [];
    for (const result of settled) {
      if (result.status === "fulfilled") candidates.push(...result.value);
    }
    return [...new Set(candidates)];
  };

const failure = (name: string, error: unknown): Error =>
  new Error(
    `buicl: plugin '${name}': ${error instanceof Error ? error.message : String(error)}`,
    { cause: error },
  );

const composeHooks = <G extends Args>(
  app: Hooks<G> | undefined,
  runtimes: readonly RuntimeHooks<G>[],
): Hooks<G> | undefined => {
  if (app === undefined && runtimes.length === 0) return undefined;

  return {
    // The application is the outermost wrapper: its hooks run first and its
    // cleanup runs last, with the plugins nested in declaration order.
    beforeRun: async (ctx) => {
      await app?.beforeRun?.(ctx);
      for (const runtime of runtimes) await runtime.beforeRun?.(ctx);
    },
    afterRun: async (ctx) => {
      // Cleanup is a guarantee: every hook gets to run even when an earlier one
      // rejects. The first failure is rethrown afterwards.
      const errors: unknown[] = [];
      for (const runtime of [...runtimes].reverse()) {
        try {
          await runtime.afterRun?.(ctx);
        } catch (error) {
          errors.push(error);
        }
      }
      try {
        await app?.afterRun?.(ctx);
      } catch (error) {
        errors.push(error);
      }
      if (errors.length > 0) throw errors[0];
    },
    onError: async (error, io) => {
      const handled = await app?.onError?.(error, io);
      if (handled !== undefined) return handled;
      for (const runtime of runtimes) {
        const code = await runtime.onError?.(error, io);
        if (code !== undefined) return code;
      }
      return undefined;
    },
  };
};

const composeParseHooks = <G extends Args>(
  runtimes: readonly RuntimeHooks<G>[],
): ParseHooks => {
  const before: NonNullable<RuntimeHooks<G>["beforeParse"]>[] = [];
  const after: NonNullable<RuntimeHooks<G>["afterParse"]>[] = [];
  for (const runtime of runtimes) {
    if (runtime.beforeParse !== undefined) before.push(runtime.beforeParse);
    if (runtime.afterParse !== undefined) after.push(runtime.afterParse);
  }

  return {
    ...(before.length === 0
      ? {}
      : {
        beforeParse: async (argv: readonly string[], io: IO) => {
          let current = argv;
          for (const hook of before) {
            const next = await hook(current, io);
            if (next !== undefined) current = next;
          }
          return current;
        },
      }),
    ...(after.length === 0
      ? {}
      : {
        afterParse: async (invocation: ParsedInvocation, io: IO) => {
          let current = invocation;
          for (const hook of after) {
            const next = await hook(current, io);
            if (next !== undefined) current = next;
          }
          return current;
        },
      }),
  };
};

/**
 * Apply every plugin to a declaration.
 *
 * Plugins run in array order. Globals and duplicate plugin names are rejected
 * here; argument-table collisions are left to the compiler, which knows the
 * whole scope. A plugin that throws is reported with its name.
 *
 * @param config - The declaration.
 * @param settings - Per-plugin settings, keyed by plugin name.
 */
export const applyPlugins = <G extends Args = Args>(
  config: CliConfig<G>,
  settings: Readonly<Record<string, unknown>> = {},
): PluginState<G> => {
  const globals: Args = { ...(config.globals ?? {}) };
  const commands: CommandMap = {};
  const messages: Partial<Messages> = { ...config.messages };
  const footer: string[] = [...(config.footer ?? [])];
  const completions: CompletionProvider[] = [];
  const validators: ((cli: PluginCliInfo) => void)[] = [];
  const runtimes: RuntimeHooks<G>[] = [];
  const names = new Set<string>();
  let manpage: ((cli: PluginCliInfo, options: ManpageOptions) => string) | undefined;

  if (config.complete !== undefined) completions.push(config.complete);

  for (const plugin of config.plugins ?? []) {
    if (names.has(plugin.name)) {
      throw new Error(`buicl: plugin '${plugin.name}' is declared more than once`);
    }
    names.add(plugin.name);

    let contribution: PluginContribution | void;
    try {
      contribution = plugin.setup?.({
        config,
        settings: settings[plugin.name],
      });
    } catch (error) {
      throw failure(plugin.name, error);
    }

    if (plugin.runtime !== undefined) runtimes.push(plugin.runtime);
    if (contribution === undefined) continue;

    for (const [key, spec] of Object.entries(contribution.globals ?? {})) {
      if (Object.hasOwn(globals, key)) {
        throw new Error(
          `buicl: plugin '${plugin.name}': global option '${key}' is already declared`,
        );
      }
      globals[key] = spec;
    }

    Object.assign(commands, contribution.commands);
    Object.assign(messages, contribution.messages);
    footer.push(...(contribution.footer ?? []));
    if (contribution.complete !== undefined) completions.push(contribution.complete);
    if (contribution.manpage !== undefined) manpage = contribution.manpage;

    const validate = contribution.validate;
    if (validate !== undefined) {
      validators.push((cli) => {
        try {
          validate(cli);
        } catch (error) {
          throw failure(plugin.name, error);
        }
      });
    }
  }

  const complete =
    completions.length === 0
      ? undefined
      : completions.length === 1
        ? completions[0]
        : composeCompletion(completions);
  const hooks = composeHooks(config.hooks, runtimes);

  return {
    config: {
      ...config,
      ...(Object.keys(globals).length === 0 ? {} : { globals: globals as G }),
      ...(Object.keys(messages).length === 0 ? {} : { messages }),
      ...(footer.length === 0 ? {} : { footer }),
      ...(complete === undefined ? {} : { complete }),
      ...(hooks === undefined ? {} : { hooks }),
    },
    commands,
    parseHooks: composeParseHooks(runtimes),
    validate: validators,
    ...(manpage === undefined ? {} : { manpage }),
  };
};
