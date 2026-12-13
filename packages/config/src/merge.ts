/** Merging file values over defaults, and environment overrides over both. */

/** True for a JSON object, as opposed to an array, null or a scalar. */
export const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Fill in defaults the file did not set, recursing into nested objects.
 *
 * `{ ui: { color: "auto", width: 80 } }` under `{ ui: { color: "always" } }`
 * keeps `width`; arrays and scalars from the file replace defaults wholesale.
 */
export const mergeDefaults = (defaults: unknown, value: unknown): unknown => {
  if (!isPlainObject(defaults) || !isPlainObject(value)) return value;
  const merged: Record<string, unknown> = { ...defaults };
  for (const [key, nested] of Object.entries(value)) {
    // JSON.parse keeps `__proto__` as an own key, but `merged["__proto__"] = x`
    // invokes the setter and swaps the prototype instead. The values would then
    // be readable as inherited properties while `Object.keys`-based validation
    // never sees them. When defaults owns the key, the spread above copied it as
    // an own data property, so assignment updates it safely and can merge.
    const owned = Object.hasOwn(defaults, key);
    if (key === "__proto__" && !owned) continue;
    merged[key] = owned ? mergeDefaults(defaults[key], nested) : nested;
  }
  return merged;
};

/**
 * Recursively drop `__proto__` own keys from parsed data.
 *
 * `JSON.parse` keeps the key as an own property, but any later assignment or
 * `Object.assign` would invoke the setter and replace the target's prototype.
 * Stripping it at the boundary keeps every consumer safe, whether or not
 * defaults are merged in.
 */
export const stripProtoKeys = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(stripProtoKeys);
  if (!isPlainObject(value)) return value;
  const clean: Record<string, unknown> = {};
  for (const [key, nested] of Object.entries(value)) {
    if (key === "__proto__") continue;
    clean[key] = stripProtoKeys(nested);
  }
  return clean;
};

/** Paths to every scalar or array leaf of a JSON value. */
const leafPaths = (value: unknown, path: string[] = [], out: string[][] = []): string[][] => {
  if (isPlainObject(value) && Object.keys(value).length > 0) {
    for (const [key, nested] of Object.entries(value)) leafPaths(nested, [...path, key], out);
    return out;
  }
  if (path.length > 0) out.push(path);
  return out;
};

/** One key segment as it appears in an environment variable: camelCase to UPPER_SNAKE. */
const envSegment = (segment: string): string =>
  segment
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .toUpperCase();

/** A JSON value when the text parses as one, the raw string otherwise. */
const parseEnvValue = (raw: string): unknown => {
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
};

/** Replace one path in a JSON tree without mutating the original. */
const setPath = (value: unknown, path: readonly string[], next: unknown): unknown => {
  if (path.length === 0) return next;
  const [head, ...rest] = path;
  if (head === undefined || !isPlainObject(value)) return value;
  return { ...value, [head]: setPath(value[head], rest, next) };
};

/**
 * Apply environment overrides to a config object.
 *
 * Only keys already present in `data` are overridden: `PREFIX_UI__COLOR` maps
 * to `ui.color` (`__` nests, camelCase becomes UPPER_SNAKE). Values are parsed
 * as JSON when possible, so `true`, `1` and `[1,2]` keep their type. Unknown
 * variables are ignored.
 *
 * @param data - The config value to override.
 * @param prefix - Variable prefix, e.g. `"OTENKI"`.
 * @param env - The environment to read.
 */
export const applyEnvOverrides = <T>(
  data: T,
  prefix: string,
  env: Readonly<Record<string, string | undefined>>,
): T => {
  if (!isPlainObject(data)) return data;

  let result: unknown = data;
  for (const path of leafPaths(data)) {
    const key = `${prefix}_${path.map(envSegment).join("__")}`;
    const raw = env[key];
    if (raw === undefined) continue;
    result = setPath(result, path, parseEnvValue(raw));
  }

  return result as T;
};
