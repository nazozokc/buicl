/**
 * Turning `argv` into tokens.
 *
 * The tokenizer is schema-free: it cannot know whether `-n5` is the flag `-n`
 * with value `5` or the three flags `-n -5`. Short tokens are therefore kept as
 * a character bundle that the resolver unpacks with the real specs in hand.
 */

/** One lexical unit of the command line. */
export type Token =
  | { readonly kind: "long"; readonly raw: string; readonly name: string; readonly value?: string }
  | {
      readonly kind: "short";
      readonly raw: string;
      readonly chars: string;
      readonly value?: string;
    }
  | { readonly kind: "positional"; readonly raw: string }
  | { readonly kind: "terminator" };

/**
 * Split `argv` into tokens.
 *
 * - `--` ends option parsing; everything after it stays literal
 * - `--name` / `--name=value`
 * - `-x` / `-x=value` / `-abc` / `-n5` (unpacked later)
 * - `-` alone is a positional, as is anything that is not flag-shaped
 *
 * @param argv - Arguments, without the runtime and script name.
 */
export const tokenize = (argv: readonly string[]): Token[] => {
  const tokens: Token[] = [];
  let terminated = false;

  for (const raw of argv) {
    if (terminated) {
      tokens.push({ kind: "positional", raw });
      continue;
    }

    if (raw === "--") {
      tokens.push({ kind: "terminator" });
      terminated = true;
      continue;
    }

    if (raw.startsWith("--")) {
      const separator = raw.indexOf("=", 2);
      const name = separator === -1 ? raw.slice(2) : raw.slice(2, separator);
      if (name === "") {
        tokens.push({ kind: "positional", raw });
        continue;
      }
      tokens.push(
        separator === -1
          ? { kind: "long", raw, name }
          : { kind: "long", raw, name, value: raw.slice(separator + 1) },
      );
      continue;
    }

    if (raw.length > 1 && raw.startsWith("-")) {
      const separator = raw.indexOf("=", 1);
      tokens.push(
        separator === -1
          ? { kind: "short", raw, chars: raw.slice(1) }
          : { kind: "short", raw, chars: raw.slice(1, separator), value: raw.slice(separator + 1) },
      );
      continue;
    }

    tokens.push({ kind: "positional", raw });
  }

  return tokens;
};
