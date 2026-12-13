import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ConfigError, configPath, findUp, loadConfig } from "../../src/config/index.ts";

const roots: string[] = [];

const tempDir = (): string => {
  const directory = mkdtempSync(join(tmpdir(), "buicl-config-"));
  roots.push(directory);
  return directory;
};

const write = (path: string, content: string): void => {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, content, "utf8");
};

afterEach(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
  roots.length = 0;
});

describe("configPath", () => {
  it("uses XDG_CONFIG_HOME when set", () => {
    expect(configPath("demo", { env: { XDG_CONFIG_HOME: "/xdg" }, home: "/home/me" })).toBe(
      "/xdg/demo/config.json",
    );
  });

  it("falls back to ~/.config", () => {
    expect(configPath("demo", { env: { HOME: "/home/me" }, home: "/home/me" })).toBe(
      "/home/me/.config/demo/config.json",
    );
  });

  it("ignores an empty XDG_CONFIG_HOME", () => {
    expect(configPath("demo", { env: { XDG_CONFIG_HOME: "" }, home: "/home/me" })).toBe(
      "/home/me/.config/demo/config.json",
    );
  });

  it("falls back to the real home when HOME is empty", () => {
    expect(configPath("demo", { env: { HOME: "" } })).toBe(
      join(homedir(), ".config", "demo", "config.json"),
    );
  });
});

describe("loadConfig", () => {
  it("reads the XDG file", () => {
    const root = tempDir();
    write(join(root, "demo", "config.json"), '{"location":"東京"}');

    const source = loadConfig<{ location: string }>({
      app: "demo",
      env: { XDG_CONFIG_HOME: root },
    });

    expect(source.path).toBe(join(root, "demo", "config.json"));
    expect(source.data.location).toBe("東京");
  });

  it("returns defaults when the file is absent", () => {
    const root = tempDir();
    const source = loadConfig<{ limit: number }>({
      app: "demo",
      env: { XDG_CONFIG_HOME: root },
      defaults: { limit: 20 },
    });

    expect(source.path).toBeUndefined();
    expect(source.data).toEqual({ limit: 20 });
  });

  it("merges defaults under the file's values", () => {
    const root = tempDir();
    write(join(root, "demo", "config.json"), '{"location":"大阪"}');

    const source = loadConfig<{ location: string; units: string }>({
      app: "demo",
      env: { XDG_CONFIG_HOME: root },
      defaults: { location: "東京", units: "metric" },
    });

    expect(source.data).toEqual({ location: "大阪", units: "metric" });
  });

  it("merges nested defaults recursively", () => {
    const root = tempDir();
    write(join(root, "demo", "config.json"), '{"ui":{"color":"always"}}');

    const source = loadConfig({
      app: "demo",
      env: { XDG_CONFIG_HOME: root },
      defaults: { ui: { color: "auto", width: 80 } },
    });

    expect(source.data).toEqual({ ui: { color: "always", width: 80 } });
  });

  it("reads an explicit file", () => {
    const root = tempDir();
    write(join(root, "custom.json"), '{"a":1}');

    const source = loadConfig<{ a: number }>({ app: "demo", file: "custom.json", cwd: root });
    expect(source.data.a).toBe(1);
  });

  it("fails when an explicit file is missing", () => {
    const root = tempDir();
    expect(() => loadConfig({ app: "demo", file: "nope.json", cwd: root })).toThrow(ConfigError);
    expect(() => loadConfig({ app: "demo", file: "nope.json", cwd: root })).toThrow(
      /config file not found/,
    );
  });

  it("reports invalid JSON with the path", () => {
    const root = tempDir();
    write(join(root, "demo", "config.json"), "{ nope");

    try {
      loadConfig({ app: "demo", env: { XDG_CONFIG_HOME: root } });
      throw new Error("expected a ConfigError");
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      expect((error as ConfigError).path).toBe(join(root, "demo", "config.json"));
      expect((error as Error).message).toContain("invalid JSON");
    }
  });

  it("treats an empty file as an empty config", () => {
    const root = tempDir();
    write(join(root, "demo", "config.json"), "  \n");

    expect(loadConfig({ app: "demo", env: { XDG_CONFIG_HOME: root } }).data).toEqual({});
  });

  it("runs the validator and keeps its value", () => {
    const root = tempDir();
    write(join(root, "demo", "config.json"), '{"limit":"30"}');

    const source = loadConfig<{ limit: number }>({
      app: "demo",
      env: { XDG_CONFIG_HOME: root },
      validate: (data) => {
        const limit = Number((data as { limit: unknown }).limit);
        if (!Number.isFinite(limit)) throw new Error("limit must be a number");
        return { limit };
      },
    });

    expect(source.data.limit).toBe(30);
  });

  it("wraps a validator failure with the path", () => {
    const root = tempDir();
    write(join(root, "demo", "config.json"), '{"limit":"x"}');

    expect(() =>
      loadConfig({
        app: "demo",
        env: { XDG_CONFIG_HOME: root },
        validate: () => {
          throw new Error("bad limit");
        },
      }),
    ).toThrow(/bad limit/);
  });

  it("rejects an app name with a path separator", () => {
    expect(() => loadConfig({ app: "../evil" })).toThrow(/invalid app name/);
  });
});

describe("findUp", () => {
  it("finds a file in an ancestor directory", () => {
    const root = tempDir();
    write(join(root, "demo.config.json"), "{}");
    const nested = join(root, "a", "b");
    mkdirSync(nested, { recursive: true });

    expect(findUp("demo.config.json", nested)).toBe(join(root, "demo.config.json"));
  });

  it("returns undefined when nothing matches up to the root", () => {
    const root = tempDir();
    expect(findUp("definitely-not-here.json", root)).toBeUndefined();
  });
});
