# Shell completion

`cli.completion(shell)` returns a completion script for bash / zsh / fish. The command tree itself is the source of completion information, so you never have to maintain the script by hand.

```ts
const script = cli.completion("bash");
```

Supported shells are exposed as `SUPPORTED_SHELLS` and the `Shell` type.

```ts
import { SUPPORTED_SHELLS } from "@buicl/full";
// ["bash", "zsh", "fish"]
```

## Installation

### bash

```sh
# ~/.bashrc
eval "$(my-cli completion bash)"
```

### zsh

Save the generated output to a completion directory and load it from `compinit`.

```sh
my-cli completion zsh > ~/.zsh/completions/_my-cli
```

`~/.zsh/completions` must be in `$fpath`.

### fish

```fish
my-cli completion fish > ~/.config/fish/completions/my-cli.fish
```

fish determines the command from the file name, so place it at `completions/<コマンド名>.fish`.

## Using it from the runtime

`RunContext.completion(shell)` returns the same script. Use it when you want to add a `completion` command to your CLI.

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

## What gets completed

- Subcommands at the current level (including aliases) and `help`
- Options at that level (including `--no-` derivatives)
- Value candidates from `oneOf` / `choices` (fish)
- Hidden commands don't appear as candidates, but they can still be run
