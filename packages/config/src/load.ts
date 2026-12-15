/**
 * Reading an app's JSON config from disk.
 *
 * This is the only module that reads a config file, which is why the package is
 * a subpath export: a CLI that has no config file never loads it.
 */

import { existsSync, readFileSync } from "node:fs";
import { ConfigError } from "./errors.ts";
import { applyEnvOverrides, isPlainObject, mergeDefaults, stripProtoKeys } from "./merge.ts";
import { assertAppName, configPaths, resolveConfigPath } from "./path.ts";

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
  assertAppName(options.app);
  const env = options.env ?? process.env;
  const envOverrides = (value: unknown): unknown => {
    if (options.envPrefix === undefined) return value;
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(options.envPrefix)) {
      throw new ConfigError(`invalid env prefix '${options.envPrefix}'`);
    }
    return applyEnvOverrides(value, options.envPrefix, env);
  };
  const location = resolveConfigPath({
    app: options.app,
    ...(options.file === undefined ? {} : { file: options.file }),
    ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
    ...(options.home === undefined ? {} : { home: options.home }),
    env,
  });
  // An explicit file is the only candidate; otherwise the user config wins
  // over the system directories.
  const candidates = location.explicit
    ? [location.path]
    : configPaths(options.app, {
      ...(options.home === undefined ? {} : { home: options.home }),
      env,
    });
  const fallbackPath = candidates[0] ?? location.path;
  const path = candidates.find((candidate) => existsSync(candidate));

  /**
   * Apply the environment overrides and the validator to whatever was found.
   *
   * Both the file and the defaults path go through this: an env override can
   * make a default invalid, so skipping validation when no file exists would
   * let unvalidated data through.
   */
  const finalize = (source: string | undefined, value: unknown): ConfigSource<T> => {
    const data = envOverrides(value);
    if (options.validate === undefined) return { path: source, data: data as T };
    try {
      return { path: source, data: options.validate(data, source ?? fallbackPath) };
    } catch (error) {
      if (error instanceof ConfigError) throw error;
      throw new ConfigError(error instanceof Error ? error.message : String(error), {
        path: source ?? fallbackPath,
        cause: error,
      });
    }
  };

  if (path === undefined) {
    if (location.explicit) {
      throw new ConfigError(`config file not found: ${fallbackPath}`, { path: fallbackPath });
    }
    return finalize(undefined, options.defaults ?? {});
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

  let data: unknown = stripProtoKeys(parsed);
  if (options.defaults !== undefined && isPlainObject(options.defaults) && isPlainObject(data)) {
    data = mergeDefaults(options.defaults, data);
  }

  return finalize(path, data);
};
