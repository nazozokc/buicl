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
3. `~/.config/<app>/config.json`（`XDG_CONFIG_HOME` が未設定・空のとき）

ファイルがなければ `defaults` を返します（エラーにはなりません）。ファイルは存在するものの、JSON が不正、読み込めない、検証に失敗した場合は `ConfigError` になります。

## オプション

```ts
interface LoadConfigOptions<T> {
  app: string;                 // 設定ディレクトリ名。英数字で始まる必要がある
  file?: string;               // 明示ファイル。相対パスは cwd 基準
  env?: Record<string, string | undefined>;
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

## ユーティリティ

```ts
import { configPath, findUp } from "@buicl/full/config";

configPath("my-cli");            // ~/.config/my-cli/config.json
findUp(".git");                  // 祖先ディレクトリを探す
```

`findUp(name, from?)` は独立したユーティリティで、`loadConfig` の自動検索には使われません。

## なぜ JSON だけか

YAML / TOML のパーサは「ゼロ依存」と両立しません。必要ならアプリ側で依存を足し、`file` オプションで読み込ませてください。
