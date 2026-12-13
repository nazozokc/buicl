/**
 * Reading an app's JSON config from disk.
 *
 * This is the only module that reads a config file, which is why the package is
 * a subpath export: a CLI that has no config file never loads it.
 */

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ConfigError } from "./errors.ts";
import { applyEnvOverrides, isPlainObject, mergeDefaults } from "./merge.ts";
import { configPath } from "./path.ts";

/** Where to look, and how to check what was found. */
export interface LoadConfigOptions<T> {
  /** Directory name under the config root, e.g. `otenki`. */
  readonly app: string;
  /** Explicit file; relative paths resolve against `cwd`. Must exist. */
  readonly file?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  /**
   * Prefix for environment overrides, e.g. `"OTENKI"`.
   *
   * `OTENKI_UI__COLOR` overrides `ui.color`; only keys already present in the
   * merged config are touched. Values are parsed as JSON when possible.
   */
  readonly envPrefix?: string;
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
  const envOverrides = (value: unknown): unknown => {
    if (options.envPrefix === undefined) return value;
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(options.envPrefix)) {
      throw new ConfigError(`invalid env prefix '${options.envPrefix}'`);
    }
    return applyEnvOverrides(value, options.envPrefix, env);
  };
  const path = explicit
    ? resolve(cwd, options.file as string)
    : configPath(options.app, {
        env,
        ...(options.home === undefined ? {} : { home: options.home }),
      });

  if (!existsSync(path)) {
    if (explicit) throw new ConfigError(`config file not found: ${path}`, { path });
    return { path: undefined, data: envOverrides(options.defaults ?? {}) as T };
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

  data = envOverrides(data);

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
