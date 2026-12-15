/**
 * Writing an app's JSON config back to disk.
 *
 * The write is atomic (temp file plus rename), so a crash never leaves a
 * half-written config behind. Only this module and the loader touch the
 * filesystem.
 */

import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { ConfigError } from "./errors.ts";
import { isPlainObject, mergeDefaults } from "./merge.ts";
import type { ConfigLocation } from "./path.ts";
import { assertAppName, resolveConfigPath } from "./path.ts";

/** What to write, and where. */
export interface SaveConfigOptions<T> extends ConfigLocation {
  readonly data: T;
  /** Indentation: a number of spaces, or `false` for compact JSON. Defaults to 2. */
  readonly pretty?: number | false;
  /** Merge over the existing file instead of replacing it. */
  readonly merge?: boolean;
}

/**
 * Write an app's JSON config, creating the directory if needed.
 *
 * @param options - Data, app name and path overrides.
 * @returns The path written.
 */
export const saveConfig = <T>(options: SaveConfigOptions<T>): string => {
  assertAppName(options.app);
  const { path } = resolveConfigPath(options);
  const indent = options.pretty === false ? undefined : (options.pretty ?? 2);

  let data: unknown = options.data;
  if (options.merge === true && existsSync(path)) {
    let existing: unknown;
    try {
      existing = JSON.parse(readFileSync(path, "utf8") || "{}");
    } catch (error) {
      throw new ConfigError(`invalid JSON in ${path}`, { path, cause: error });
    }
    data =
      isPlainObject(existing) && isPlainObject(options.data)
        ? mergeDefaults(existing, options.data)
        : options.data;
  }

  let json: string | undefined;
  try {
    json = JSON.stringify(data, null, indent);
  } catch (error) {
    throw new ConfigError(`cannot serialise config: ${path}`, { path, cause: error });
  }
  if (json === undefined) {
    throw new ConfigError(`config data for ${path} is not serialisable`, { path });
  }

  const temporary = `${path}.${process.pid}.${Date.now()}.tmp`;
  try {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(temporary, `${json}\n`, "utf8");
    renameSync(temporary, path);
  } catch (error) {
    try {
      unlinkSync(temporary);
    } catch {
      // The temp file may not exist; the original error is what matters.
    }
    throw new ConfigError(`cannot write config file: ${path}`, { path, cause: error });
  }

  return path;
};

/**
 * Whether a config file already exists for an app.
 *
 * @param options - App name and path overrides.
 */
export const configExists = (options: ConfigLocation): boolean =>
  existsSync(resolveConfigPath(options).path);
