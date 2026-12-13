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
