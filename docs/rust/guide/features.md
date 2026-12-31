# Feature flags

The `buicl` crate has no runtime dependencies. Its Cargo features control the
optional modules.

| Feature | Module | Default |
| --- | --- | --- |
| `completion` | Shell completion scripts | Yes |
| `config` | JSON config, merging, XDG paths, and saving | Yes |
| `manpage` | Roff manpage rendering | Yes |
| `prompt` | Interactive and line-based prompts | Yes |
| `render` | Tables, columns, logger, and spinner | Yes |

## Full and core-only builds

The default feature set enables all listed modules:

```toml
[dependencies]
buicl = "0.1"
```

Disable defaults for the core-only build:

```toml
[dependencies]
buicl = { version = "0.1", default-features = false }
```

Enable only the modules you need:

```toml
[dependencies]
buicl = { version = "0.1", default-features = false, features = ["prompt", "render"] }
```

Feature modules and their root re-exports are compiled only when enabled. The
core command declaration, parser, help, IO, plugins, and validation remain
available without optional features.

The Rust API is synchronous. Pattern validation uses a predicate and label
rather than a regular expression, and environment values are snapshotted when
the IO object is created. See the [crate API reference](https://docs.rs/buicl)
for the complete surface.
