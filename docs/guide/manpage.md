# manpage

`cli.manpage(options?)` returns the whole CLI as a single page of roff. It is generated from the same declarations as `--help` and doesn't depend on the current time.

```ts
const page = cli.manpage({
  section: 1,
  date: "2026-12-13",
  source: "notes 1.0.0",
});
```

Write the generated output to stdout from a build script or a dedicated subcommand.

```ts
process.stdout.write(cli.manpage());
```

## Options

| Option | Default | Meaning |
| --- | --- | --- |
| `section` | `1` | Manual section number |
| `date` | empty | Header date. When empty, the output is deterministic |
| `source` | `name version` | Header source |
| `manual` | CLI name | Header manual name |
| `includeHidden` | `false` | Include hidden commands |
| `files` | none | `[path, description]` entries for the FILES section |

## Output rules

- Global options appear once at the root
- Options specific to each command appear only in that command's `.SS` section
- Examples are rendered for the root and for every command; a custom option uses its `placeholder` as the value label
- Hidden commands are excluded by default
- Omitting `date` makes it empty, so the same declarations always produce the same output

## Built-in command and subpath

`@buicl/full`'s `defineCli` adds a hidden `manpage` command, so the CLI can print its own page:

```sh
my-cli manpage > my-cli.1
```

The renderer is also available directly:

```ts
import { renderManpage } from "@buicl/full/manpage";
```

`RunContext.manpage(options?)` exposes it to your own commands with the same options as `cli.manpage`.
