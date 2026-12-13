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

## 何が補完されるか

- 現在の階層のサブコマンド（エイリアス含む）と `help`
- その階層のオプション（`--no-` 派生含む）
- `oneOf` / `choices` の値候補（fish）
- hidden コマンドは候補に出ないが、実行はできる
