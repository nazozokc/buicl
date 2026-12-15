import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  applyEnvOverrides,
  ConfigError,
  configExists,
  configPath,
  configPaths,
  findUp,
  loadConfig,
  mergeDefaults,
  saveConfig,
} from "../src/index.ts";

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
      join("/xdg", "demo", "config.json"),
    );
  });

  it("falls back to ~/.config", () => {
    expect(configPath("demo", { env: { HOME: "/home/me" }, home: "/home/me" })).toBe(
      join("/home/me", ".config", "demo", "config.json"),
    );
  });

  it("ignores an empty XDG_CONFIG_HOME", () => {
    expect(configPath("demo", { env: { XDG_CONFIG_HOME: "" }, home: "/home/me" })).toBe(
      join("/home/me", ".config", "demo", "config.json"),
    );
  });

  it("falls back to the real home when HOME is empty", () => {
    expect(configPath("demo", { env: { HOME: "" } })).toBe(
      join(homedir(), ".config", "demo", "config.json"),
    );
  });

  it("ignores a relative XDG_CONFIG_HOME", () => {
    expect(configPath("demo", { env: { XDG_CONFIG_HOME: "relative" }, home: "/home/me" })).toBe(
      join("/home/me", ".config", "demo", "config.json"),
    );
  });

  it("lists the user and system config files in order", () => {
    expect(
      configPaths("demo", {
        env: {
          XDG_CONFIG_HOME: "/xdg",
          XDG_CONFIG_DIRS: ["/etc/xdg", "/usr/local/etc/xdg", "", "relative"].join(delimiter),
        },
        home: "/home/me",
      }),
    ).toEqual([
      join("/xdg", "demo", "config.json"),
      join("/etc/xdg", "demo", "config.json"),
      join("/usr/local/etc/xdg", "demo", "config.json"),
    ]);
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

  it("ignores a __proto__ key instead of replacing the prototype", () => {
    const root = tempDir();
    write(join(root, "demo", "config.json"), '{"__proto__":{"admin":true}}');

    const source = loadConfig({
      app: "demo",
      env: { XDG_CONFIG_HOME: root },
      defaults: { ui: { color: "auto" } },
    });

    const data = source.data as Record<string, unknown>;
    expect(Object.hasOwn(data, "admin")).toBe(false);
    expect(data.admin).toBeUndefined();
    expect(Object.getPrototypeOf(data)).toBe(Object.prototype);
    expect(data.ui).toEqual({ color: "auto" });
  });

  it("falls back to a system config directory", () => {
    const user = tempDir();
    const system = tempDir();
    write(join(system, "demo", "config.json"), '{"location":"system"}');

    const source = loadConfig<{ location: string }>({
      app: "demo",
      env: { XDG_CONFIG_HOME: user, XDG_CONFIG_DIRS: system },
    });

    expect(source.path).toBe(join(system, "demo", "config.json"));
    expect(source.data.location).toBe("system");
  });

  it("prefers the user config over a system one", () => {
    const user = tempDir();
    const system = tempDir();
    write(join(user, "demo", "config.json"), '{"location":"user"}');
    write(join(system, "demo", "config.json"), '{"location":"system"}');

    const source = loadConfig<{ location: string }>({
      app: "demo",
      env: { XDG_CONFIG_HOME: user, XDG_CONFIG_DIRS: system },
    });

    expect(source.data.location).toBe("user");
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

  it("strips __proto__ from the file even without defaults", () => {
    const root = tempDir();
    write(join(root, "demo", "config.json"), '{"__proto__":{"polluted":true},"ok":1}');

    const source = loadConfig({ app: "demo", env: { XDG_CONFIG_HOME: root } });

    expect(Object.hasOwn(source.data, "__proto__")).toBe(false);
    expect(Object.getPrototypeOf(source.data)).toBe(Object.prototype);
    expect(source.data).toEqual({ ok: 1 });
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

  it("runs the validator when no config file exists", () => {
    const root = tempDir();
    const seen: unknown[] = [];

    const source = loadConfig<{ limit: number }>({
      app: "demo",
      env: { XDG_CONFIG_HOME: root },
      defaults: { limit: 20 },
      validate: (data) => {
        seen.push(data);
        const limit = Number((data as { limit: unknown }).limit);
        if (!Number.isFinite(limit)) throw new Error("limit must be a number");
        return { limit };
      },
    });

    expect(seen).toEqual([{ limit: 20 }]);
    expect(source).toEqual({ path: undefined, data: { limit: 20 } });
  });

  it("validates an environment override applied to defaults", () => {
    const root = tempDir();

    expect(() =>
      loadConfig({
        app: "demo",
        env: { XDG_CONFIG_HOME: root, DEMO_LIMIT: '"x"' },
        envPrefix: "DEMO",
        defaults: { limit: 20 },
        validate: (data) => {
          const limit = (data as { limit: unknown }).limit;
          if (typeof limit !== "number") throw new Error("limit must be a number");
          return { limit };
        },
      }),
    ).toThrow(/limit must be a number/);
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

describe("mergeDefaults", () => {
  it("does not merge an inherited default", () => {
    const defaults = Object.create({ ui: { color: "auto", width: 80 } }) as Record<string, unknown>;
    expect(mergeDefaults(defaults, { ui: { color: "always" } })).toEqual({
      ui: { color: "always" },
    });
  });

  it("merges an own __proto__ default without changing the prototype", () => {
    const defaults = JSON.parse('{"__proto__":{"color":"auto","width":80}}');
    const value = JSON.parse('{"__proto__":{"color":"always"}}');
    const merged = mergeDefaults(defaults, value) as Record<string, unknown>;
    expect(Object.hasOwn(merged, "__proto__")).toBe(true);
    expect(merged["__proto__"]).toEqual({ color: "always", width: 80 });
    expect(Object.getPrototypeOf(merged)).toBe(Object.prototype);
  });
});

describe("applyEnvOverrides", () => {
  const base = { ui: { color: "auto", width: 80 }, logLevel: "info", tags: ["a"] };

  it("overrides existing keys by normalized path", () => {
    expect(
      applyEnvOverrides(base, "DEMO", {
        DEMO_UI__COLOR: "always",
        DEMO_LOG_LEVEL: "debug",
        DEMO_UI__WIDTH: "120",
      }),
    ).toEqual({
      ui: { color: "always", width: 120 },
      logLevel: "debug",
      tags: ["a"],
    });
  });

  it("parses JSON values and falls back to strings", () => {
    expect(
      applyEnvOverrides({ on: false, list: [1], name: "x" }, "D", {
        D_ON: "true",
        D_LIST: "[1,2]",
        D_NAME: "y",
      }),
    ).toEqual({ on: true, list: [1, 2], name: "y" });
  });

  it("ignores unknown keys and other prefixes", () => {
    expect(applyEnvOverrides(base, "DEMO", { DEMO_NOPE: "1", OTHER_UI__COLOR: "x" })).toEqual(base);
  });

  it("does not mutate the input", () => {
    applyEnvOverrides(base, "DEMO", { DEMO_UI__COLOR: "never" });
    expect(base.ui.color).toBe("auto");
  });

  it("leaves non-objects alone", () => {
    expect(applyEnvOverrides("x", "D", { D: "y" })).toBe("x");
  });
});

describe("environment overrides", () => {
  it("applies over the file and defaults", () => {
    const root = tempDir();
    write(join(root, "demo", "config.json"), '{"ui":{"color":"always"}}');

    const source = loadConfig({
      app: "demo",
      env: { XDG_CONFIG_HOME: root, DEMO_UI__COLOR: "never", DEMO_UI__WIDTH: "120" },
      defaults: { ui: { color: "auto", width: 80 } },
      envPrefix: "DEMO",
    });

    expect(source.data).toEqual({ ui: { color: "never", width: 120 } });
  });

  it("applies without a config file", () => {
    const source = loadConfig({
      app: "demo",
      env: { XDG_CONFIG_HOME: tempDir(), DEMO_LIMIT: "5" },
      defaults: { limit: 20 },
      envPrefix: "DEMO",
    });

    expect(source.data).toEqual({ limit: 5 });
  });

  it("rejects an invalid prefix", () => {
    expect(() =>
      loadConfig({ app: "demo", env: { XDG_CONFIG_HOME: tempDir() }, envPrefix: "1BAD" }),
    ).toThrow(/invalid env prefix/);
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

describe("saveConfig", () => {
  it("writes to the XDG path and creates the directory", () => {
    const home = tempDir();
    const path = saveConfig({ app: "demo", data: { a: 1 }, env: {}, home });
    expect(path).toBe(join(home, ".config", "demo", "config.json"));
    expect(configExists({ app: "demo", env: {}, home })).toBe(true);
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ a: 1 });
  });

  it("round-trips through loadConfig", () => {
    const home = tempDir();
    saveConfig({ app: "demo", data: { ui: { color: false } }, env: {}, home });
    const loaded = loadConfig<{ ui: { color: boolean } }>({ app: "demo", env: {}, home });
    expect(loaded.data).toEqual({ ui: { color: false } });
  });

  it("honours an explicit file and the pretty flag", () => {
    const directory = tempDir();
    const file = join(directory, "custom.json");
    const path = saveConfig({ app: "demo", file, data: { a: 1 }, pretty: false });
    expect(path).toBe(file);
    expect(readFileSync(file, "utf8")).toBe('{"a":1}\n');
  });

  it("merges over an existing file when asked", () => {
    const home = tempDir();
    saveConfig({
      app: "demo",
      data: { ui: { color: "auto", width: 80 }, keep: true },
      env: {},
      home,
    });
    const path = saveConfig({
      app: "demo",
      data: { ui: { color: "always" } },
      env: {},
      home,
      merge: true,
    });

    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({
      ui: { color: "always", width: 80 },
      keep: true,
    });
  });

  it("rejects merging into invalid JSON", () => {
    const home = tempDir();
    write(configPath("demo", { env: {}, home }), "{ nope");
    expect(() =>
      saveConfig({ app: "demo", data: {}, env: {}, home, merge: true }),
    ).toThrow(/invalid JSON/);
  });

  it("rejects an invalid app name", () => {
    expect(() => saveConfig({ app: "../escape", data: {} })).toThrow(ConfigError);
  });

  it("rejects data that cannot be serialised", () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(() => saveConfig({ app: "demo", data: cyclic, home: tempDir() })).toThrow(
      /cannot serialise/,
    );
  });
});
