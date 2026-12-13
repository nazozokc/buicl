/**
 * Argument builders.
 *
 * Each builder returns a spec whose literal options survive in the type, which
 * is what lets `Values` drop `undefined` for arguments with a `default` and
 * narrow `choices` to a union of literals.
 */

import type {
  BooleanArg,
  CountArg,
  CustomArg,
  EnvNames,
  NumberArg,
  PositionalArg,
  StringArg,
} from "./types.ts";

/** An empty option bag: the type of "no options given". */
export type NoOptions = Record<never, never>;

/** Fields shared by every option builder. */
interface OptionCommon {
  readonly description?: string;
  readonly short?: string;
  readonly env?: EnvNames;
  readonly hidden?: boolean;
  readonly deprecated?: boolean | string;
}

/** Options accepted by `arg.string`. */
export interface StringOptions extends OptionCommon {
  readonly multiple?: boolean;
  readonly required?: boolean;
  readonly default?: string;
  readonly choices?: readonly string[];
  readonly min?: number;
  readonly max?: number;
  readonly pattern?: RegExp;
}

/** Options accepted by `arg.number`. */
export interface NumberOptions extends OptionCommon {
  readonly multiple?: boolean;
  readonly required?: boolean;
  readonly default?: number;
  readonly min?: number;
  readonly max?: number;
}

/** Options accepted by `arg.boolean`. */
export interface BooleanOptions extends OptionCommon {
  readonly required?: boolean;
  readonly default?: boolean;
  readonly negatable?: boolean;
}

/** Options accepted by `arg.count`. */
export interface CountOptions extends OptionCommon {
  readonly default?: number;
}

/** Options accepted by `arg.custom`. */
export interface CustomOptions<T> extends OptionCommon {
  readonly multiple?: boolean;
  readonly required?: boolean;
  readonly default?: T;
  readonly placeholder?: string;
}

/** Options accepted by `arg.positional`. */
export interface PositionalOptions {
  readonly description?: string;
  readonly required?: boolean;
  readonly multiple?: boolean;
  readonly default?: string;
  readonly choices?: readonly string[];
  readonly min?: number;
  readonly max?: number;
  readonly hidden?: boolean;
  readonly deprecated?: boolean | string;
}

/**
 * Declare a string option: `--name <value>`.
 *
 * @param options - Description, short form, repetition and validation rules.
 */
export const string = <const O extends StringOptions = NoOptions>(
  options?: O,
): Omit<StringArg, keyof O> & O =>
  ({ kind: "string", ...(options ?? ({} as O)) }) as Omit<StringArg, keyof O> & O;

/**
 * Declare a number option: `--name <value>`, coerced and range-checked.
 *
 * @param options - Description, short form, repetition and validation rules.
 */
export const number = <const O extends NumberOptions = NoOptions>(
  options?: O,
): Omit<NumberArg, keyof O> & O =>
  ({ kind: "number", ...(options ?? ({} as O)) }) as Omit<NumberArg, keyof O> & O;

/**
 * Declare a boolean switch: `--name`. Pass `negatable: false` to reject
 * `--no-name`.
 *
 * @param options - Description, short form, default and negation rules.
 */
export const boolean = <const O extends BooleanOptions = NoOptions>(
  options?: O,
): Omit<BooleanArg, keyof O> & O =>
  ({ kind: "boolean", ...(options ?? ({} as O)) }) as Omit<BooleanArg, keyof O> & O;

/**
 * Declare a counting flag: `-v`, `-vv`, `--verbose --verbose`. Each occurrence
 * adds one; the value is always a number (default `0`).
 *
 * @param options - Description, short form, default and environment fallback.
 */
export const count = <const O extends CountOptions = NoOptions>(
  options?: O,
): Omit<CountArg, keyof O> & O =>
  ({ kind: "count", ...(options ?? ({} as O)) }) as Omit<CountArg, keyof O> & O;

/**
 * Declare an option parsed by your own function.
 *
 * The spec is no longer a plain serialisable object: `parse` is a function.
 * Everything else (help, env fallback, repetition) still derives from it.
 *
 * @param options - Parse function plus the usual option settings.
 */
export const custom = <T, const O extends CustomOptions<T> = NoOptions>(
  options: O & { readonly parse: (raw: string) => T },
): Omit<CustomArg<T>, keyof O> & NoInfer<O> =>
  ({ kind: "custom", ...options }) as Omit<CustomArg<T>, keyof O> & NoInfer<O>;

/**
 * Declare a positional argument.
 *
 * A single positional is required unless `required: false`; a repeated one is
 * optional and always yields an array.
 *
 * @param options - Description, requiredness and repetition.
 */
export const positional = <const O extends PositionalOptions = NoOptions>(
  options?: O,
): Omit<PositionalArg, keyof O> & O =>
  ({ kind: "positional", ...(options ?? ({} as O)) }) as Omit<PositionalArg, keyof O> & O;

/** Options accepted by `arg.oneOf`. */
export type OneOfOptions<C extends readonly string[]> = Omit<
  StringOptions,
  "choices" | "default"
> & {
  readonly default?: NoInfer<C>[number];
};

/** The spec produced by `arg.oneOf`. */
export type OneOfArg<C extends readonly string[], O> = Omit<StringArg, keyof O | "choices"> & {
  readonly choices: C;
} & O;

/**
 * Declare a string option restricted to a literal set: `--mode <value>` where
 * the value type is `"add" | "remove"`.
 *
 * @param choices - Non-empty tuple of accepted values.
 * @param options - Remaining string option settings.
 */
export const oneOf = <
  const C extends readonly [string, ...string[]],
  const O extends OneOfOptions<C> = NoOptions,
>(
  choices: C,
  options?: O,
): OneOfArg<C, O> => ({ kind: "string", choices, ...(options ?? ({} as O)) }) as OneOfArg<C, O>;

/**
 * The builder namespace, so call sites read `arg.string(...)`,
 * `arg.positional(...)`.
 */
export const arg = {
  string,
  number,
  boolean,
  count,
  custom,
  positional,
  oneOf,
  enum: oneOf,
} as const;
