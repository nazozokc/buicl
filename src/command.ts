/** Declaring a command. */

import type { Args, Command, CommandDeclaration } from "./types.ts";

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
