# 設定ファイル

`@buicl/full/config` は JSON + XDG の設定ローダです。`node:fs` を使う唯一のモジュールなのでサブパスに分かれており、設定を使わない CLI はファイルシステム API をロードしません。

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

## 読み込み順

1. `file` を明示した場合: `cwd` 基準で解決し、**存在必須**
2. `$XDG_CONFIG_HOME/<app>/config.json`
3. `~/.config/<app>/config.json`（`XDG_CONFIG_HOME` が未設定・空・相対パスのとき）
4. `$XDG_CONFIG_DIRS/<app>/config.json` の各絶対パス（順番どおり。既定は `/etc/xdg`）

存在する最初のファイルが使われます。XDG の相対パス指定は仕様どおり無視されます。

ファイルがなければ `defaults` を返します（エラーにはなりません）。ファイルは存在するものの、JSON が不正、読み込めない、検証に失敗した場合は `ConfigError` になります。

## オプション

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

返り値は `{ path, data }` です。`path` は実際に読んだファイル、何もなければ `undefined`。

## defaults のマージ

`defaults` とファイルの両方がプレーンオブジェクトなら、ネストしたオブジェクトは再帰的にマージされます。配列とスカラーはファイル側が丸ごと置き換えます。

```ts
// defaults: { ui: { color: "auto", width: 80 } }
// file:     { ui: { color: "always" } }
// result:   { ui: { color: "always", width: 80 } }
```

## 環境変数による上書き

`envPrefix` を指定すると、ファイルと defaults の上に環境変数を重ねられます。

```ts
loadConfig({
  app: "otenki",
  defaults: { ui: { color: "auto" }, limit: 20 },
  envPrefix: "OTENKI",
});
// OTENKI_UI__COLOR=always OTENKI_LIMIT=5
// → { ui: { color: "always" }, limit: 5 }
```

- マージ後の設定に既にあるキーだけを上書きする。未知の変数は無視
- `__` はネスト（`UI__COLOR` → `ui.color`）、camelCase は UPPER_SNAKE に対応（`logLevel` → `LOG_LEVEL`）
- 値は JSON として解釈できればその型（`true`、`5`、`[1,2]`）、できなければ文字列のまま

ファイルシステムを触らず同じ変換だけを使いたい場合は `applyEnvOverrides(data, prefix, env)` を import できます。

## ユーティリティ

```ts
import { configPath, configPaths, findUp } from "@buicl/full/config";

configPath("my-cli");           // ~/.config/my-cli/config.json
configPaths("my-cli");          // [ユーザーパス, ...システムパス]
findUp(".git");                 // 祖先ディレクトリを探す
```

`findUp(name, from?)` は独立したユーティリティで、`loadConfig` の自動検索には使われません。`configPaths` は探索順の全候補を返します。

## 保存

```ts
import { configExists, saveConfig } from "@buicl/full/config";

saveConfig({ app: "my-cli", data: { ui: { color: "always" } } });
// → ~/.config/my-cli/config.json（ディレクトリ作成・原子的に書き込み）

configExists({ app: "my-cli" }); // true
```

- `loadConfig` が読むのと同じパスに書く（明示 `file`、なければ XDG の場所）
- `env` / `home` / `cwd` の上書きは読み込みとまったく同じ
- 一時ファイルに書いて rename するので、途中で落ちても半端な設定は残らない
- `pretty: false` で詰めた JSON。既定は 2 スペース字下げ + 末尾改行
- `merge: true` で既存ファイルに `data` を深くマージしてから書く（配列とスカラーは `data` が勝つ）
- 循環参照、既存 JSON の破損、不正な app 名は `ConfigError`

## なぜ JSON だけか

YAML / TOML のパーサは「ゼロ依存」と両立しません。必要ならアプリ側で依存を足し、`file` オプションで読み込ませてください。
