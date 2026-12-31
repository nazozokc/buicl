import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as root from "../src/index.ts";
import * as completion from "../src/completion.ts";
import * as config from "../src/config.ts";
import * as manpage from "../src/manpage.ts";
import * as prompt from "../src/prompt.ts";
import * as chat from "../src/chat.ts";
import * as render from "../src/render.ts";
import * as testing from "../src/testing.ts";

/**
 * The public surface of `@buicl/full`, subpath by subpath.
 *
 * Removing or renaming an export is a breaking change; this snapshot makes it
 * a test failure instead of an accident. Regenerate intentionally with
 * `UPDATE_API_SNAPSHOT=1 pnpm --filter @buicl/full test` and review the diff.
 */
const snapshotPath = new URL("./api-snapshot.json", import.meta.url);

const surface = (): Record<string, string[]> => ({
  ".": Object.keys(root).sort(),
  "./completion": Object.keys(completion).sort(),
  "./config": Object.keys(config).sort(),
  "./manpage": Object.keys(manpage).sort(),
  "./prompt": Object.keys(prompt).sort(),
  "./chat": Object.keys(chat).sort(),
  "./render": Object.keys(render).sort(),
  "./testing": Object.keys(testing).sort(),
});

describe("public API", () => {
  it("matches the checked-in snapshot", () => {
    const actual = surface();
    if (process.env.UPDATE_API_SNAPSHOT === "1") {
      writeFileSync(snapshotPath, `${JSON.stringify(actual, null, 2)}\n`);
    }
    const expected = JSON.parse(readFileSync(snapshotPath, "utf8")) as Record<string, string[]>;
    expect(actual).toEqual(expected);
  });
});
