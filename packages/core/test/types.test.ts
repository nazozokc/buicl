/**
 * Compile-time checks for `Values`. Nothing here runs; `tsc` is the test.
 */

import { expect, it } from "vitest";
import { arg } from "../src/arg.ts";
import { defineCli } from "../src/cli.ts";
import { command } from "../src/command.ts";
import type { CliConfig, Values } from "../src/types.ts";

type Expect<T extends true> = T;
type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

const specs = {
  named: arg.string({ default: "x" }),
  optional: arg.string(),
  required: arg.number({ required: true }),
  repeated: arg.string({ multiple: true }),
  mode: arg.oneOf(["a", "b"], { default: "a" }),
  enumNoDefault: arg.oneOf(["c", "d"]),
  flag: arg.boolean(),
  flagDefault: arg.boolean({ default: true }),
  counter: arg.count(),
  counterDefault: arg.count({ default: 2 }),
  url: arg.custom({ parse: (raw) => new URL(raw) }),
  lengths: arg.custom({ parse: (raw) => raw.length, multiple: true }),
  positional: arg.positional(),
  optionalPositional: arg.positional({ required: false }),
  rest: arg.positional({ multiple: true }),
};

type V = Values<typeof specs>;

export type _named = Expect<Equal<V["named"], string>>;
export type _optional = Expect<Equal<V["optional"], string | undefined>>;
export type _required = Expect<Equal<V["required"], number>>;
export type _repeated = Expect<Equal<V["repeated"], string[] | undefined>>;
export type _mode = Expect<Equal<V["mode"], "a" | "b">>;
export type _enumNoDefault = Expect<Equal<V["enumNoDefault"], "c" | "d" | undefined>>;
export type _flag = Expect<Equal<V["flag"], boolean | undefined>>;
export type _flagDefault = Expect<Equal<V["flagDefault"], boolean>>;
export type _counter = Expect<Equal<V["counter"], number>>;
export type _counterDefault = Expect<Equal<V["counterDefault"], number>>;
export type _url = Expect<Equal<V["url"], URL | undefined>>;
export type _lengths = Expect<Equal<V["lengths"], number[] | undefined>>;
export type _positional = Expect<Equal<V["positional"], string>>;
export type _optionalPositional = Expect<Equal<V["optionalPositional"], string | undefined>>;
export type _rest = Expect<Equal<V["rest"], string[]>>;

// A required key must not be optional, and vice versa.
type RequiredKeys = {
  [K in keyof V]-?: Pick<V, K> extends Required<Pick<V, K>> ? K : never;
}[keyof V];
export type _requiredKeys = Expect<
  Equal<
    RequiredKeys,
    | "named"
    | "required"
    | "mode"
    | "flagDefault"
    | "counter"
    | "counterDefault"
    | "positional"
    | "rest"
  >
>;

const globals = {
  json: arg.boolean(),
  verbose: arg.boolean({ default: false }),
};

// The run function must see both the command's arguments and the globals.
defineCli({
  name: "typed",
  globals,
  commands: (cmd) => ({
    go: cmd({
      args: { name: arg.positional(), count: arg.number({ default: 1 }) },
      run: ({ values }) => {
        const json: boolean | undefined = values.json;
        const verbose: boolean = values.verbose;
        const name: string = values.name;
        const count: number = values.count;
        return json === true && verbose ? name.length + count : 0;
      },
    }),
  }),
});

// Hooks see the globals, too.
export const typedConfig: CliConfig<typeof globals> = {
  name: "typed",
  globals,
  hooks: {
    beforeRun: (ctx) => {
      const json: boolean | undefined = ctx.values.json;
      void json;
    },
  },
};

// A CLI without globals keeps the permissive hook context it had before.
export const legacyConfig: CliConfig = {
  name: "legacy",
  hooks: {
    beforeRun: (ctx) => {
      const value: unknown = ctx.values.anything;
      void value;
    },
  },
};

// Inference through defineCli's own config argument works as well.
defineCli({
  name: "inline",
  globals,
  hooks: {
    beforeRun: (ctx) => {
      const json: boolean | undefined = ctx.values.json;
      void json;
    },
  },
  commands: {},
});

// A parent's arguments reach a child built through its command factory.
command({
  args: { verbose: arg.count(), level: arg.number({ default: 1 }) },
  commands: (cmd) => ({
    go: cmd({
      args: { name: arg.positional() },
      run: ({ values }) => {
        const verbose: number = values.verbose;
        const level: number = values.level;
        const name: string = values.name;
        return verbose + level + name.length;
      },
    }),
  }),
});

it("is checked at compile time", () => {
  expect(true).toBe(true);
});
