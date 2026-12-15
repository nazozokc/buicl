# Configuration file

`@buicl/full/config` is a JSON + XDG configuration loader. It is the only module that uses `node:fs`, so it lives in its own subpath: a CLI that doesn't use configuration never loads the filesystem API.

```ts
import { loadConfig } from "@buicl/full/config";

const { data, path } = loadConfig({
  app: "my-cli",
  defaults: { color: "auto", limit: 20 },
  validate(value) {
    if (typeof value !== "object" || value === null) throw new Error("expected an object");
    return value as { color: string; limit: number };
  },
});
```

## Load order

1. When `file` is given explicitly: resolved relative to `cwd`, and **must exist**
2. `$XDG_CONFIG_HOME/<app>/config.json`
3. `~/.config/<app>/config.json` (when `XDG_CONFIG_HOME` is unset, empty or relative)
4. Each absolute entry of `$XDG_CONFIG_DIRS/<app>/config.json`, in order (default `/etc/xdg`)

The first file that exists wins. Relative XDG entries are ignored, as the XDG spec requires.

If no file exists, the `defaults` are returned (this is not an error). If a file exists but its JSON is invalid, it can't be read, or validation fails, a `ConfigError` is thrown.

## Options

```ts
interface LoadConfigOptions<T> {
  app: string;                 // 設定ディレクトリ名。英数字で始まる必要がある
  file?: string;               // 明示ファイル。相対パスは cwd 基準
  env?: Record<string, string | undefined>;
  envPrefix?: string;          // 環境変数オーバーライドの接頭辞（例 "OTENKI"）
  cwd?: string;
  home?: string;               // $HOME の上書き（テスト用）
  defaults?: T;                // ファイルが設定しないキーの既定値
  validate?: (data: unknown, path: string) => T;
}
```

The return value is `{ path, data }`. `path` is the file that was actually read, or `undefined` if none was.

## Merging defaults

If both `defaults` and the file are plain objects, nested objects are merged recursively. Arrays and scalars are replaced entirely by the file's value.

```ts
// defaults: { ui: { color: "auto", width: 80 } }
// file:     { ui: { color: "always" } }
// result:   { ui: { color: "always", width: 80 } }
```

## Environment overrides

Set `envPrefix` to layer environment variables over the file and defaults.

```ts
loadConfig({
  app: "otenki",
  defaults: { ui: { color: "auto" }, limit: 20 },
  envPrefix: "OTENKI",
});
// OTENKI_UI__COLOR=always OTENKI_LIMIT=5
// → { ui: { color: "always" }, limit: 5 }
```

- Only keys already present in the merged config are overridden; unknown variables are ignored
- `__` nests (`UI__COLOR` → `ui.color`) and camelCase becomes UPPER_SNAKE (`logLevel` → `LOG_LEVEL`)
- Values are parsed as JSON when possible (`true`, `5`, `[1,2]`); otherwise they stay strings

`applyEnvOverrides(data, prefix, env)` is exported if you want the same mapping without touching the filesystem.

## Utilities

```ts
import { configPath, configPaths, findUp } from "@buicl/full/config";

configPath("my-cli");           // ~/.config/my-cli/config.json
configPaths("my-cli");          // [user path, ...system paths]
findUp(".git");                 // 祖先ディレクトリを探す
```

`findUp(name, from?)` is a standalone utility and is not used for `loadConfig`'s automatic lookup. `configPaths` returns every candidate in lookup order.

## Saving

```ts
import { configExists, saveConfig } from "@buicl/full/config";

saveConfig({ app: "my-cli", data: { ui: { color: "always" } } });
// → ~/.config/my-cli/config.json (directory created, written atomically)

configExists({ app: "my-cli" }); // true
```

- Writes to the same path `loadConfig` reads: an explicit `file`, else the XDG location
- `env` / `home` / `cwd` overrides work exactly like loading
- The write goes to a temporary file and is renamed into place, so a crash never leaves half a config
- `pretty: false` writes compact JSON; the default is 2-space indentation plus a trailing newline
- `merge: true` deep-merges `data` over the existing file instead of replacing it (arrays and scalars from `data` win)
- A cyclic value, invalid existing JSON or an invalid app name throws `ConfigError`

## Why JSON only

YAML / TOML parsers are incompatible with "zero dependencies". If you need them, add the dependency on the application side and load the file through the `file` option.
