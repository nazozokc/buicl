/**
 * JSON configuration in the XDG location.
 *
 * This module is the only one that imports `node:fs`, which is why it is a
 * subpath export: a CLI that has no config file never loads it. YAML and TOML
 * are deliberately absent — a parser would end the zero-dependency promise.
 */

import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

/** A configuration problem the user can fix: bad JSON, missing file, bad shape. */
export class ConfigError extends Error {
  /** The file the problem came from, when there is one. */
  readonly path: string | undefined;

  constructor(message: string, options: { path?: string; cause?: unknown } = {}) {
    super(message);
    this.name = "ConfigError";
    if (options.path !== undefined) this.path = options.path;
    if (options.cause !== undefined) this.cause = options.cause;
  }
}

/** Where to look, and how to check what was found. */
export interface LoadConfigOptions<T> {
  /** Directory name under the config root, e.g. `otenki`. */
  readonly app: string;
  /** Explicit file; relative paths resolve against `cwd`. Must exist. */
  readonly file?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly cwd?: string;
  /** Overrides `$HOME`; useful in tests. */
  readonly home?: string;
  /** Values filled in for keys the file does not set. */
  readonly defaults?: T;
  /** Check and narrow the parsed value; throw to reject it. */
  readonly validate?: (data: unknown, path: string) => T;
}

/** What was loaded, and from where. */
export interface ConfigSource<T> {
  /** The file read, or `undefined` when nothing existed. */
  readonly path: string | undefined;
  readonly data: T;
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Fill in defaults the file did not set, recursing into nested objects.
 *
 * `{ ui: { color: "auto", width: 80 } }` under `{ ui: { color: "always" } }`
 * keeps `width`; arrays and scalars from the file replace defaults wholesale.
 */
const mergeDefaults = (defaults: unknown, value: unknown): unknown => {
  if (!isPlainObject(defaults) || !isPlainObject(value)) return value;
  const merged: Record<string, unknown> = { ...defaults };
  for (const [key, nested] of Object.entries(value)) {
    merged[key] = key in defaults ? mergeDefaults(defaults[key], nested) : nested;
  }
  return merged;
};

/**
 * The XDG path for an app's config file.
 *
 * @param app - Directory name under the config root.
 * @param options - Environment and home overrides.
 */
export const configPath = (
  app: string,
  options: { env?: Readonly<Record<string, string | undefined>>; home?: string } = {},
): string => {
  const env = options.env ?? process.env;
  const home = options.home ?? (env.HOME !== undefined && env.HOME !== "" ? env.HOME : homedir());
  const root =
    env.XDG_CONFIG_HOME !== undefined && env.XDG_CONFIG_HOME !== ""
      ? env.XDG_CONFIG_HOME
      : join(home, ".config");
  return join(root, app, "config.json");
};

/**
 * Search a directory and its ancestors for a file.
 *
 * @param name - File name to look for.
 * @param from - Directory to start at; defaults to the working directory.
 */
export const findUp = (name: string, from: string = process.cwd()): string | undefined => {
  let directory = resolve(from);

  for (;;) {
    const candidate = join(directory, name);
    if (existsSync(candidate)) return candidate;
    const parent = dirname(directory);
    if (parent === directory) return undefined;
    directory = parent;
  }
};

/**
 * Read an app's JSON config, or fall back to `defaults`.
 *
 * Order: an explicit `file` if given (and it must exist), otherwise
 * `$XDG_CONFIG_HOME/<app>/config.json`, otherwise `~/.config/<app>/config.json`.
 * An absent file is not an error; a malformed one is.
 *
 * @param options - App name, overrides, defaults and an optional validator.
 */
export const loadConfig = <T = Record<string, unknown>>(
  options: LoadConfigOptions<T>,
): ConfigSource<T> => {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(options.app)) {
    throw new ConfigError(`invalid app name '${options.app}'`);
  }

  const env = options.env ?? process.env;
  const cwd = options.cwd ?? process.cwd();
  const explicit = options.file !== undefined;
  const path = explicit
    ? resolve(cwd, options.file as string)
    : configPath(options.app, {
        env,
        ...(options.home === undefined ? {} : { home: options.home }),
      });

  if (!existsSync(path)) {
    if (explicit) throw new ConfigError(`config file not found: ${path}`, { path });
    return { path: undefined, data: (options.defaults ?? {}) as T };
  }

  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    throw new ConfigError(`cannot read config file: ${path}`, { path, cause: error });
  }

  let parsed: unknown = {};
  if (text.trim() !== "") {
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new ConfigError(`invalid JSON in ${path}: ${detail}`, { path, cause: error });
    }
  }

  let data: unknown = parsed;
  if (options.defaults !== undefined && isPlainObject(options.defaults) && isPlainObject(parsed)) {
    data = mergeDefaults(options.defaults, parsed);
  }

  if (options.validate === undefined) return { path, data: data as T };

  try {
    return { path, data: options.validate(data, path) };
  } catch (error) {
    if (error instanceof ConfigError) throw error;
    throw new ConfigError(error instanceof Error ? error.message : String(error), {
      path,
      cause: error,
    });
  }
};
