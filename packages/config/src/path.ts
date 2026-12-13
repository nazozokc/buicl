/** Where config files live and how to find them. */

import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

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
