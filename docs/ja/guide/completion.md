# シェル補完

`cli.completion(shell)` は bash / zsh / fish 向けの補完スクリプトを返します。コマンドツリーがそのまま補完の情報源なので、スクリプトを手で保守する必要はありません。

```ts
const script = cli.completion("bash");
```

対応シェルは `SUPPORTED_SHELLS` と `Shell` 型で公開されています。

```ts
import { SUPPORTED_SHELLS } from "@buicl/full";
// ["bash", "zsh", "fish"]
```

## 導入

### bash

```sh
# ~/.bashrc
eval "$(my-cli completion bash)"
```

### zsh

生成結果を補完ディレクトリに保存し、`compinit` から読み込みます。

```sh
my-cli completion zsh > ~/.zsh/completions/_my-cli
```

`~/.zsh/completions` が `$fpath` に入っている必要があります。

### fish

```fish
my-cli completion fish > ~/.config/fish/completions/my-cli.fish
```

fish はファイル名からコマンドを判断するので、`completions/<コマンド名>.fish` に置きます。

## ランタイムから使う

`RunContext.completion(shell)` も同じスクリプトを返します。CLI に `completion` コマンドを追加したい場合はこれを使います。

```ts
const cli = defineCli({
  name: "my-cli",
  commands: {
    completion: command({
      args: { shell: arg.oneOf(["bash", "zsh", "fish"]) },
      run: ({ values, completion, io }) => {
        io.stdout(completion(values.shell));
      },
    }),
  },
});
```

## 動的補完

`complete` を宣言すると、入力に応じた候補を返せます。生成スクリプトは隠しコマンド `__complete` 経由でそれを呼びます。

```ts
const cli = defineCli({
  name: "my-cli",
  complete: ({ words, current, path }) => {
    if (path[0] === "deploy" && current.startsWith("--env")) return ["dev", "prod"];
    return [];
  },
  commands: { /* ... */ },
});
```

- `words` はプログラム名より後の入力すべて（現在の途中入力も含む）
- `current` は補完中の語（`words` の最後）
- `path` は解決できた範囲のコマンドパス
- 候補は 1 行 1 個で出力される。provider が例外を投げてもシェルを壊さないよう無視される
- スクリプトがコールバックするのは provider を宣言したときだけ

## 何が補完されるか

- 現在の階層のサブコマンド（エイリアス含む）と `help`
- その階層のオプション（`--no-` 派生含む）
- `oneOf` / `choices` の値候補（bash / zsh / fish）
- 宣言されていれば `complete` が返す候補
- hidden コマンドは候補に出ないが、実行はできる
