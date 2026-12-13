#!/usr/bin/env node
/**
 * A small CLI written only with eazcli: one positional, a repeated one, a
 * number option, a defaulted enum, negation, and a nested group. Run it with
 * `node examples/otenki.ts --help`.
 *
 * The command surface mirrors otenki's, which is the shape this library is
 * meant to absorb: same flags, same help, no parser of its own.
 */

import { arg, command, defineCli, main, UsageError, withGlobals } from "../src/index.ts";

const globals = { json: arg.boolean({ description: "print raw JSON" }) } as const;
const cmd = withGlobals(globals);

const cli = defineCli({
  name: "otenki",
  version: "0.3.2",
  description: "view weather for any place on earth from the terminal",
  args: globals,
  commands: {
    today: cmd({
      description: "current weather",
      args: {
        location: arg.positional({ multiple: true, description: "place name or lat lon pair" }),
      },
      run: ({ values, io }) => {
        const place = values.location.join(" ");
        if (values.json === true) {
          io.stdout(`${JSON.stringify({ place, weather: "sunny", celsius: 21 })}\n`);
          return;
        }
        io.stdout(`${place}: sunny, 21°C\n`);
      },
    }),
    weekly: cmd({
      description: "7 day forecast",
      args: {
        location: arg.positional({ multiple: true, description: "place name or lat lon pair" }),
      },
      run: ({ values, io }) => {
        const place = values.location.join(" ") || "(configured location)";
        io.stdout(`${place}: 7 days of sunshine\n`);
      },
    }),
    locate: command({
      description: "resolve a place name to latitude and longitude",
      args: {
        place: arg.positional({ description: "place name" }),
        all: arg.boolean({ description: "list every candidate" }),
        limit: arg.number({ short: "n", default: 1, min: 1, description: "how many candidates" }),
      },
      run: ({ values, io }) => {
        io.stdout(
          `${values.place} → 35.68, 139.76 (${values.all === true ? "all" : values.limit})\n`,
        );
      },
    }),
    cache: command({
      description: "manage the place name cache",
      args: { clear: arg.boolean({ description: "drop every cached lookup" }) },
      run: ({ values }) => {
        if (values.clear !== true) throw new UsageError("--clear を指定してください");
      },
    }),
    config: command({
      description: "inspect the configuration",
      commands: {
        show: command({
          description: "print the current configuration",
          run: ({ io }) => io.stdout("{}\n"),
        }),
      },
    }),
  },
  footer: ["Set a default location in $XDG_CONFIG_HOME/otenki/config.json."],
});

await main(cli);
