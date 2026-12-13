/** Error types a CLI author can raise, plus the exit code each one implies. */

/** The invocation was wrong: bad flag, missing value, unknown command. Exit 2. */
export class UsageError extends Error {
  /** A usage line or hint printed under the message. */
  readonly hint?: string;

  constructor(message: string, options: { hint?: string; cause?: unknown } = {}) {
    super(message);
    this.name = "UsageError";
    if (options.hint !== undefined) this.hint = options.hint;
    if (options.cause !== undefined) this.cause = options.cause;
  }
}

/** An option that does not exist in the resolved command. Exit 2. */
export class UnknownOptionError extends UsageError {
  readonly option: string;

  constructor(option: string, suggestion?: string) {
    super(
      suggestion === undefined
        ? `unknown option '${option}'`
        : `unknown option '${option}' — did you mean '${suggestion}'?`,
    );
    this.name = "UnknownOptionError";
    this.option = option;
  }
}

/** A command name that does not exist at the resolved level. Exit 2. */
export class UnknownCommandError extends UsageError {
  readonly command: string;

  constructor(command: string, suggestion?: string) {
    super(
      suggestion === undefined
        ? `unknown command '${command}'`
        : `unknown command '${command}' — did you mean '${suggestion}'?`,
    );
    this.name = "UnknownCommandError";
    this.command = command;
  }
}

/** A value that failed its spec's validation. Exit 2. */
export class InvalidValueError extends UsageError {
  constructor(message: string) {
    super(message);
    this.name = "InvalidValueError";
  }
}

/** The exit code an error maps to. */
export const exitCodeOf = (error: unknown): number => (error instanceof UsageError ? 2 : 1);
