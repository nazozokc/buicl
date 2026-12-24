//! Command declarations and the run context.

use std::error::Error;
use std::sync::Arc;

use crate::arg::{ArgSpec, Deprecated, Values};
use crate::io::Io;

/// What a command's `run` function may return: an exit code, or an error to
/// report through `onError` / the default reporter.
pub type RunFn =
    Arc<dyn Fn(&RunContext) -> Result<i32, Box<dyn Error + Send + Sync>> + Send + Sync>;

/// A `beforeRun` / `afterRun` hook.
pub type HookFn =
    Arc<dyn Fn(&RunContext) -> Result<(), Box<dyn Error + Send + Sync>> + Send + Sync>;

/// An `afterRun` hook, which also learns how the command ended.
pub type AfterRunFn =
    Arc<dyn Fn(&RunContext, &RunOutcome) -> Result<(), Box<dyn Error + Send + Sync>> + Send + Sync>;

/// An `onError` hook: return an exit code to replace the default report.
pub type OnErrorFn = Arc<dyn Fn(&(dyn Error + 'static), &dyn Io) -> Option<i32> + Send + Sync>;

/// Returns completion candidates for one position.
pub type CompletionProvider = Arc<
    dyn Fn(&CompletionContext) -> Result<Vec<String>, Box<dyn Error + Send + Sync>> + Send + Sync,
>;

/// Alias matching the TS name for completion providers.
pub type CompletionFn = CompletionProvider;

/// What a finished command left behind, handed to `afterRun`.
///
/// Exactly one field is set: `result` when the command returned, `error` when
/// it failed. The command's own failure is still reported after the hooks run.
#[derive(Debug, Default)]
pub struct RunOutcome {
    pub result: Option<i32>,
    /// The error message, when the command failed.
    pub error: Option<String>,
}

/// Lifecycle hooks around a single invocation.
#[derive(Clone, Default)]
pub struct Hooks {
    pub before_run: Option<HookFn>,
    pub after_run: Option<AfterRunFn>,
    pub on_error: Option<OnErrorFn>,
}

impl Hooks {
    pub fn new() -> Self {
        Hooks::default()
    }

    pub fn before_run<F>(mut self, hook: F) -> Self
    where
        F: Fn(&RunContext) -> Result<(), Box<dyn Error + Send + Sync>> + Send + Sync + 'static,
    {
        self.before_run = Some(Arc::new(hook));
        self
    }

    pub fn after_run<F>(mut self, hook: F) -> Self
    where
        F: Fn(&RunContext, &RunOutcome) -> Result<(), Box<dyn Error + Send + Sync>>
            + Send
            + Sync
            + 'static,
    {
        self.after_run = Some(Arc::new(hook));
        self
    }

    pub fn on_error<F>(mut self, hook: F) -> Self
    where
        F: Fn(&(dyn Error + 'static), &dyn Io) -> Option<i32> + Send + Sync + 'static,
    {
        self.on_error = Some(Arc::new(hook));
        self
    }
}

/// Shells with a generated completion script.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Shell {
    Bash,
    Zsh,
    Fish,
    Powershell,
}

impl Shell {
    pub fn as_str(&self) -> &'static str {
        match self {
            Shell::Bash => "bash",
            Shell::Zsh => "zsh",
            Shell::Fish => "fish",
            Shell::Powershell => "powershell",
        }
    }
}

/// Identity of the CLI, handed to every run function.
#[derive(Debug, Clone)]
pub struct CliInfo {
    pub name: String,
    pub version: Option<String>,
    pub description: Option<String>,
}

/// What a `run` function receives.
pub struct RunContext<'a> {
    /// Parsed and validated values, keyed by the spec names.
    pub values: &'a Values,
    /// Positional tokens the declared arguments did not claim.
    pub positionals: &'a [String],
    /// Tokens after `--`, untouched.
    pub rest: &'a [String],
    /// Unknown option tokens accepted by a `passthrough` command, in order.
    pub passthrough: &'a [String],
    /// Resolved command path, e.g. `["tag", "rename"]`; empty for the root.
    pub path: &'a [String],
    pub io: &'a dyn Io,
    pub cli: CliInfo,
    /// Render a completion script for this CLI. Present only when the
    /// completion renderer was wired in (the `completion` feature).
    pub completion: Option<Arc<dyn Fn(Shell) -> String + Send + Sync + 'a>>,
    /// Render this CLI's manpage. Present only when wired in (the `manpage`
    /// feature).
    pub manpage: Option<Arc<dyn Fn(&ManpageOptions) -> Result<String, String> + Send + Sync + 'a>>,
}

/// What a dynamic completion provider receives.
pub struct CompletionContext {
    /// Words typed after the program name, including the current partial word.
    pub words: Vec<String>,
    /// The word being completed, i.e. the last of `words`.
    pub current: String,
    /// Best-effort resolved command path.
    pub path: Vec<String>,
}

/// Options for the manpage renderer.
#[derive(Debug, Clone, Default)]
pub struct ManpageOptions {
    /// Manual section, e.g. `1`. Defaults to `1`.
    pub section: Option<u32>,
    /// Date shown in the header. Defaults to empty, keeping output deterministic.
    pub date: Option<String>,
    /// Source shown in the header. Defaults to `name version`.
    pub source: Option<String>,
    /// Manual name shown in the header. Defaults to the CLI name.
    pub manual: Option<String>,
    /// Include commands marked `hidden`. Defaults to `false`.
    pub include_hidden: bool,
    /// Entries for the FILES section, as `[path, description]`.
    pub files: Vec<(String, String)>,
}

/// Nested commands: a fixed table, or a builder that receives the parent's
/// in-scope argument table (TS's `CommandBuilder`; kept for shape parity,
/// though the validated values are merged at parse time either way).
pub enum Commands {
    Map(Vec<(String, Command)>),
    Builder(Arc<dyn Fn(&[(String, ArgSpec)]) -> Vec<(String, Command)> + Send + Sync>),
}

impl Clone for Commands {
    fn clone(&self) -> Self {
        match self {
            Commands::Map(map) => Commands::Map(map.clone()),
            Commands::Builder(builder) => Commands::Builder(builder.clone()),
        }
    }
}

impl std::fmt::Debug for Commands {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Commands::Map(map) => f
                .debug_tuple("Map")
                .field(&map.iter().map(|(k, _)| k).collect::<Vec<_>>())
                .finish(),
            Commands::Builder(_) => f.write_str("Builder(..)"),
        }
    }
}

/// A command declaration. Build with [`Command::new`] and the chainable
/// setters; register it with `CliConfig::command`.
#[derive(Clone)]
pub struct Command {
    pub description: Option<String>,
    pub args: Vec<(String, ArgSpec)>,
    /// Extra names that resolve to this command.
    pub aliases: Vec<String>,
    pub commands: Option<Commands>,
    /// Keep the command out of the help listing.
    pub hidden: bool,
    /// Warn when this command is used.
    pub deprecated: Option<Deprecated>,
    /// Accept unknown options instead of failing; see `RunContext.passthrough`.
    pub passthrough: bool,
    /// Examples shown in the command help, as `[invocation, description]`.
    pub examples: Vec<(String, String)>,
    pub run: Option<RunFn>,
}

impl std::fmt::Debug for Command {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Command")
            .field("description", &self.description)
            .field("aliases", &self.aliases)
            .field("hidden", &self.hidden)
            .finish_non_exhaustive()
    }
}

impl Default for Command {
    fn default() -> Self {
        Command::new()
    }
}

impl Command {
    pub fn new() -> Self {
        Command {
            description: None,
            args: Vec::new(),
            aliases: Vec::new(),
            commands: None,
            hidden: false,
            deprecated: None,
            passthrough: false,
            examples: Vec::new(),
            run: None,
        }
    }

    /// Declare a command (free-function alias for `Command::new()` chains).
    pub fn builder() -> Self {
        Command::new()
    }

    pub fn description(mut self, text: impl Into<String>) -> Self {
        self.description = Some(text.into());
        self
    }

    /// Add one argument to this command's own table.
    pub fn arg(mut self, name: impl Into<String>, spec: impl Into<ArgSpec>) -> Self {
        self.args.push((name.into(), spec.into()));
        self
    }

    /// Add an alias that resolves to this command.
    pub fn alias(mut self, name: impl Into<String>) -> Self {
        self.aliases.push(name.into());
        self
    }

    pub fn aliases(mut self, names: &[&str]) -> Self {
        self.aliases = names.iter().map(|n| n.to_string()).collect();
        self
    }

    /// Add a subcommand.
    pub fn command(mut self, name: impl Into<String>, child: Command) -> Self {
        match &mut self.commands {
            Some(Commands::Map(map)) => map.push((name.into(), child)),
            Some(_) => {
                // A builder was set; appending is not possible. Replace with map
                // of just this child is wrong, so keep builder and ignore is
                // also wrong: panic with a clear developer message.
                panic!("buicl: Command::command after commands_builder; use one or the other");
            }
            None => self.commands = Some(Commands::Map(vec![(name.into(), child)])),
        }
        self
    }

    /// Set the whole subcommand table at once.
    pub fn commands(mut self, map: Vec<(String, Command)>) -> Self {
        self.commands = Some(Commands::Map(map));
        self
    }

    /// Subcommands built from the parent's in-scope arguments.
    pub fn commands_builder<F>(mut self, builder: F) -> Self
    where
        F: Fn(&[(String, ArgSpec)]) -> Vec<(String, Command)> + Send + Sync + 'static,
    {
        self.commands = Some(Commands::Builder(Arc::new(builder)));
        self
    }

    pub fn hidden(mut self, hidden: bool) -> Self {
        self.hidden = hidden;
        self
    }

    /// Mark the command deprecated (no reason).
    pub fn deprecated(mut self) -> Self {
        self.deprecated = Some(Deprecated::Flag);
        self
    }

    pub fn deprecated_with_reason(mut self, reason: impl Into<String>) -> Self {
        self.deprecated = Some(Deprecated::Reason(reason.into()));
        self
    }

    /// Accept unknown options instead of failing.
    pub fn passthrough(mut self, passthrough: bool) -> Self {
        self.passthrough = passthrough;
        self
    }

    pub fn example(
        mut self,
        invocation: impl Into<String>,
        description: impl Into<String>,
    ) -> Self {
        self.examples.push((invocation.into(), description.into()));
        self
    }

    /// The command body. Return an exit code, or an error to report.
    pub fn run<F>(mut self, run: F) -> Self
    where
        F: Fn(&RunContext) -> Result<i32, Box<dyn Error + Send + Sync>> + Send + Sync + 'static,
    {
        self.run = Some(Arc::new(run));
        self
    }

    /// Like [`Command::run`], for bodies that cannot fail.
    pub fn run_ok<F>(self, run: F) -> Self
    where
        F: Fn(&RunContext) -> i32 + Send + Sync + 'static,
    {
        self.run(move |ctx| Ok(run(ctx)))
    }
}

/// Declare a command; alias for `Command::new()` so call sites can read
/// `command().description(...)...` like the TS API.
pub fn command() -> Command {
    Command::new()
}
