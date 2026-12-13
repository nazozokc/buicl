/** Where config files live and how to find them. */

import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { ConfigError } from "./errors.ts";

/** Reject app names that would escape or mangle the config directory. */
export const assertAppName = (app: string): void => {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(app)) {
    throw new ConfigError(`invalid app name '${app}'`);
  }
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

/** Where a config file is expected: the path plus whether it was explicit. */
export interface ConfigLocation {
  readonly app: string;
  /** Explicit file; relative paths resolve against `cwd`. */
  readonly file?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly cwd?: string;
  readonly home?: string;
}

/**
 * Resolve the config file for an app.
 *
 * An explicit `file` wins (and must be honoured even if missing); otherwise
 * the XDG path is used. Shared by loading and saving so both agree.
 *
 * @param options - App name and path overrides.
 */
export const resolveConfigPath = (options: ConfigLocation): {
  readonly path: string;
  readonly explicit: boolean;
} => {
  if (options.file !== undefined) {
    return { path: resolve(options.cwd ?? process.cwd(), options.file), explicit: true };
  }
  return {
    path: configPath(options.app, {
      ...(options.env === undefined ? {} : { env: options.env }),
      ...(options.home === undefined ? {} : { home: options.home }),
    }),
    explicit: false,
  };
};
