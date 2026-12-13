/** Merging file values over defaults. */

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
    merged[key] = key in defaults ? mergeDefaults(defaults[key], nested) : nested;
  }
  return merged;
};
