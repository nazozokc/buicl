/**
 * Argument builders.
 *
 * Each builder returns a spec whose literal options survive in the type, which
 * is what lets `Values` drop `undefined` for arguments with a `default` and
 * narrow `choices` to a union of literals.
 */

import type { BooleanArg, NumberArg, PositionalArg, StringArg } from "./types.ts";

/** An empty option bag: the type of "no options given". */
export type NoOptions = Record<never, never>;

/** Options accepted by `arg.string`. */
export interface StringOptions {
  readonly description?: string;
  readonly short?: string;
  readonly multiple?: boolean;
  readonly required?: boolean;
  readonly default?: string;
  readonly choices?: readonly string[];
}

/** Options accepted by `arg.number`. */
export interface NumberOptions {
  readonly description?: string;
  readonly short?: string;
  readonly multiple?: boolean;
  readonly required?: boolean;
  readonly default?: number;
  readonly min?: number;
  readonly max?: number;
}

/** Options accepted by `arg.boolean`. */
export interface BooleanOptions {
  readonly description?: string;
  readonly short?: string;
  readonly required?: boolean;
  readonly default?: boolean;
  readonly negatable?: boolean;
}

/** Options accepted by `arg.positional`. */
export interface PositionalOptions {
  readonly description?: string;
  readonly required?: boolean;
  readonly multiple?: boolean;
  readonly default?: string;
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
  positional,
  oneOf,
  enum: oneOf,
} as const;
