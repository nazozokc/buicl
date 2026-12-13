/** Declaring a command. */

import type { Args, Command, CommandDeclaration, CommandFactory } from "./types.ts";
import { assertNoPositionals } from "./util.ts";

/**
 * Declare a command.
 *
 * The declaration keeps `A`, so `run` sees `values` typed from the argument
 * table; what is registered is the erased `Command`. That single cast is the
 * price of a command map that accepts every command regardless of its args.
 *
 * @param declaration - Description, args, nested commands and the run function.
 */
export const command = <A extends Args = Record<never, never>>(
  declaration: CommandDeclaration<A>,
): Command => declaration as unknown as Command;

/**
 * Bind a CLI's global options to a command factory.
 *
 * The globals themselves are still declared on `defineCli` so the parser and
 * help renderer can see them; this factory only carries their types into the
 * run function, where `values` contains both the global and the command's own
 * arguments.
 *
 * Global options must be options: a positional cannot appear in every command.
 *
 * @param globals - The same table passed to `defineCli` as `args`.
 */
export const withGlobals = <const G extends Args>(globals: G): CommandFactory<G> => {
  assertNoPositionals(globals, "global");

  return <const A extends Args = Record<never, never>>(
    declaration: CommandDeclaration<A, G & A>,
  ): Command => command<A>(declaration as unknown as CommandDeclaration<A>);
};

/**
 * Bind a parent command's arguments to a child command factory.
 *
 * Used by `command` when `commands` is a builder: every child sees the
 * parent's options (and anything the parent inherited) in its `values` type,
 * while the parser merges them at compile time.
 *
 * @param inherited - The parent's in-scope options.
 */
export const withInherited = <const G extends Args>(inherited: G): CommandFactory<G> => {
  assertNoPositionals(inherited, "inherited");

  return <const A extends Args = Record<never, never>>(
    declaration: CommandDeclaration<A, G & A>,
  ): Command => command<A>(declaration as unknown as CommandDeclaration<A>);
};
