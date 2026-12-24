//! `define_cli`, `create_cli` and the process-aware entry point.

use std::any::Any;
use std::collections::HashMap;
use std::error::Error;
use std::fmt;
use std::process::ExitCode;
use std::sync::Arc;

use crate::arg::ArgSpec;
use crate::command::{
    CliInfo, Command, CompletionProvider, Hooks, ManpageOptions, RunContext, RunFn, RunOutcome,
    Shell,
};
use crate::compile::{compile_cli, CompileConfig, CompiledCli};
use crate::errors::{exit_code_of, UnknownCommandError, UsageError};
use crate::help::render_help;
use crate::io::{create_io, Io, RealIo};
use crate::messages::{Messages, PartialMessages};
use crate::parse::{parse_argv, resolve_path, tokenize};
use crate::plugin::{apply_plugins, plugin_cli_info, ParsedInvocation, Plugin, PluginState};
use crate::style::create_painter;
use crate::util::sanitize;

/// A definition-time failure: invalid declaration, plugin rejection.
#[derive(Debug, Clone)]
pub struct DefineError {
    message: String,
}

impl DefineError {
    pub fn new(message: impl Into<String>) -> Self {
        DefineError {
            message: message.into(),
        }
    }

    pub fn message(&self) -> &str {
        &self.message
    }
}

impl fmt::Display for DefineError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.message)
    }
}

impl Error for DefineError {}

/// The declaration handed to `define_cli`.
#[derive(Clone)]
pub struct CliConfig {
    pub name: String,
    pub version: Option<String>,
    pub description: Option<String>,
    /// Examples shown in the root help and manpage, as `[invocation, description]`.
    pub examples: Vec<(String, String)>,
    /// Options accepted by every command, including the root.
    pub globals: Vec<(String, ArgSpec)>,
    /// The command tree.
    pub commands: Vec<(String, Command)>,
    /// Declaration extensions, applied in list order.
    pub plugins: Vec<Plugin>,
    pub hooks: Option<Hooks>,
    /// Run when no subcommand is named. Cannot be combined with `default_command`.
    pub run: Option<RunFn>,
    /// Command to dispatch to when none is named. Cannot be combined with `run`.
    pub default_command: Option<String>,
    /// Dynamic completion provider.
    pub complete: Option<CompletionProvider>,
    /// Extra lines printed at the bottom of the root help.
    pub footer: Vec<String>,
    /// Overrides for the user-facing message catalog; merged over English.
    pub messages: Option<PartialMessages>,
}

impl CliConfig {
    pub fn new(name: impl Into<String>) -> Self {
        CliConfig {
            name: name.into(),
            version: None,
            description: None,
            examples: Vec::new(),
            globals: Vec::new(),
            commands: Vec::new(),
            plugins: Vec::new(),
            hooks: None,
            run: None,
            default_command: None,
            complete: None,
            footer: Vec::new(),
            messages: None,
        }
    }

    pub fn version(mut self, version: impl Into<String>) -> Self {
        self.version = Some(version.into());
        self
    }

    pub fn description(mut self, text: impl Into<String>) -> Self {
        self.description = Some(text.into());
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

    /// Add one global option.
    pub fn global(mut self, name: impl Into<String>, spec: impl Into<ArgSpec>) -> Self {
        self.globals.push((name.into(), spec.into()));
        self
    }

    pub fn globals(mut self, globals: Vec<(String, ArgSpec)>) -> Self {
        self.globals = globals;
        self
    }

    /// Add one top-level command.
    pub fn command(mut self, name: impl Into<String>, command: Command) -> Self {
        self.commands.push((name.into(), command));
        self
    }

    pub fn commands(mut self, commands: Vec<(String, Command)>) -> Self {
        self.commands = commands;
        self
    }

    pub fn plugin(mut self, plugin: Plugin) -> Self {
        self.plugins.push(plugin);
        self
    }

    pub fn plugins(mut self, plugins: Vec<Plugin>) -> Self {
        self.plugins = plugins;
        self
    }

    pub fn hooks(mut self, hooks: Hooks) -> Self {
        self.hooks = Some(hooks);
        self
    }

    pub fn run<F>(mut self, run: F) -> Self
    where
        F: Fn(&RunContext) -> Result<i32, Box<dyn Error + Send + Sync>> + Send + Sync + 'static,
    {
        self.run = Some(Arc::new(run));
        self
    }

    pub fn default_command(mut self, name: impl Into<String>) -> Self {
        self.default_command = Some(name.into());
        self
    }

    pub fn complete<F>(mut self, provider: F) -> Self
    where
        F: Fn(
                &crate::command::CompletionContext,
            ) -> Result<Vec<String>, Box<dyn Error + Send + Sync>>
            + Send
            + Sync
            + 'static,
    {
        self.complete = Some(Arc::new(provider));
        self
    }

    pub fn footer(mut self, lines: &[&str]) -> Self {
        self.footer = lines.iter().map(|l| l.to_string()).collect();
        self
    }

    pub fn add_footer(mut self, line: impl Into<String>) -> Self {
        self.footer.push(line.into());
        self
    }

    pub fn messages(mut self, messages: PartialMessages) -> Self {
        self.messages = Some(messages);
        self
    }
}

/// Renderers a CLI definition can attach beyond the core help/run surface.
#[derive(Default)]
pub struct CliExtensions {
    pub completion: Option<Arc<dyn Fn(&CompiledCli, Shell) -> String + Send + Sync>>,
    pub manpage:
        Option<Arc<dyn Fn(&CompiledCli, &ManpageOptions) -> Result<String, String> + Send + Sync>>,
    /// Per-plugin settings, keyed by plugin name.
    pub plugin_settings: HashMap<String, Arc<dyn Any + Send + Sync>>,
}

/// A defined CLI.
pub struct Cli {
    name: String,
    version: Option<String>,
    description: Option<String>,
    /// Names of the plugins applied, in application order.
    plugins: Vec<String>,
    compiled: CompiledCli,
    completion_renderer: Option<Arc<dyn Fn(&CompiledCli, Shell) -> String + Send + Sync>>,
    manpage_renderer:
        Option<Arc<dyn Fn(&CompiledCli, &ManpageOptions) -> Result<String, String> + Send + Sync>>,
    parse_before: Vec<crate::plugin::BeforeParseFn>,
    parse_after: Vec<crate::plugin::AfterParseFn>,
}

impl Cli {
    pub fn name(&self) -> &str {
        &self.name
    }

    pub fn version(&self) -> Option<&str> {
        self.version.as_deref()
    }

    pub fn description(&self) -> Option<&str> {
        self.description.as_deref()
    }

    /// Names of the plugins applied to the declaration, in application order.
    pub fn plugin_names(&self) -> &[String] {
        &self.plugins
    }

    /// Run one invocation against the given IO and return its exit code.
    /// Never calls `process::exit`.
    pub fn run(&self, argv: &[String], io: &dyn Io) -> i32 {
        run_cli(
            &self.compiled,
            argv,
            io,
            &self.parse_before,
            &self.parse_after,
            self.completion_renderer.as_ref(),
            self.manpage_renderer.as_ref(),
        )
    }

    /// Run one invocation against the process IO.
    pub fn run_default(&self, argv: &[String]) -> i32 {
        let io = create_io(Default::default());
        self.run(argv, &io)
    }

    /// Run with `argv` taken from the process arguments (program name skipped).
    pub fn run_process(&self) -> i32 {
        let argv: Vec<String> = std::env::args().skip(1).collect();
        self.run_default(&argv)
    }

    /// Render help for a command path as a plain string.
    pub fn help(
        &self,
        path: &[String],
        color: bool,
        width: Option<usize>,
    ) -> Result<String, UnknownCommandError> {
        let painter = create_painter(color);
        render_help(&self.compiled, path, &painter, width)
    }

    /// Render a completion script for the given shell, when wired in.
    pub fn completion(&self, shell: Shell) -> Option<String> {
        self.completion_renderer
            .as_ref()
            .map(|render| render(&self.compiled, shell))
    }

    /// Render one roff manpage covering the whole command tree, when wired in.
    pub fn manpage(&self, options: &ManpageOptions) -> Result<Option<String>, String> {
        match &self.manpage_renderer {
            Some(render) => render(&self.compiled, options).map(Some),
            None => Ok(None),
        }
    }
}

/// Validate a declaration and turn it into a runnable CLI with optional
/// renderers attached.
///
/// Definition mistakes — reserved names, duplicate short flags, a repeated
/// positional that is not last, a plugin global colliding with another
/// table — are rejected here, at startup.
pub fn create_cli(config: CliConfig, extensions: CliExtensions) -> Result<Cli, DefineError> {
    let state: PluginState =
        apply_plugins(&config, &extensions.plugin_settings).map_err(DefineError::new)?;

    // Plugin commands are defaults. The feature builtin commands and the
    // declaration's own commands are merged over them in that order, so a
    // user-declared `completion`/`manpage` (or any plugin command) can be
    // replaced by naming it in the declaration.
    let mut commands: Vec<(String, Command)> = state.commands.clone();
    let upsert = |commands: &mut Vec<(String, Command)>, name: &str, command: &Command| {
        if let Some(existing) = commands.iter_mut().find(|(k, _)| k == name) {
            existing.1 = command.clone();
        } else {
            commands.push((name.to_string(), command.clone()));
        }
    };
    for (name, command) in builtin_commands() {
        upsert(&mut commands, &name, &command);
    }
    for (name, command) in &config.commands {
        upsert(&mut commands, name, command);
    }

    let messages: Messages = Messages::english().merged(&state.messages);

    let compiled = compile_cli(CompileConfig {
        name: config.name.clone(),
        version: config.version.clone(),
        description: config.description.clone(),
        examples: config.examples.clone(),
        globals: state.globals.clone(),
        commands,
        run: config.run.clone(),
        default_command: config.default_command.clone(),
        hooks: state.hooks.clone().unwrap_or_default(),
        complete: state.complete.clone(),
        footer: state.footer.clone(),
        messages,
    })
    .map_err(DefineError::new)?;

    if !state.validators.is_empty() {
        let info = plugin_cli_info(&compiled);
        for (_name, validate) in &state.validators {
            validate(&info).map_err(DefineError::new)?;
        }
    }

    #[cfg(feature = "completion")]
    let completion_renderer: Option<Arc<dyn Fn(&CompiledCli, Shell) -> String + Send + Sync>> =
        extensions.completion.clone().or_else(|| {
            Some(Arc::new(|compiled: &CompiledCli, shell: Shell| {
                crate::completion::render_completion(compiled, shell)
            })
                as Arc<dyn Fn(&CompiledCli, Shell) -> String + Send + Sync>)
        });
    #[cfg(not(feature = "completion"))]
    let completion_renderer: Option<Arc<dyn Fn(&CompiledCli, Shell) -> String + Send + Sync>> =
        extensions.completion.clone();

    let manpage_renderer: Option<
        Arc<dyn Fn(&CompiledCli, &ManpageOptions) -> Result<String, String> + Send + Sync>,
    > = if let Some(plugin_manpage) = &state.manpage {
        let renderer = plugin_manpage.clone();
        Some(Arc::new(
            move |compiled: &CompiledCli, options: &ManpageOptions| {
                Ok(renderer(&plugin_cli_info(compiled), options))
            },
        ))
    } else if extensions.manpage.is_some() {
        extensions.manpage.clone()
    } else {
        #[cfg(feature = "manpage")]
        {
            Some(
                Arc::new(|compiled: &CompiledCli, options: &ManpageOptions| {
                    crate::manpage::render_manpage(compiled, options).map_err(|e| e.to_string())
                })
                    as Arc<
                        dyn Fn(&CompiledCli, &ManpageOptions) -> Result<String, String>
                            + Send
                            + Sync,
                    >,
            )
        }
        #[cfg(not(feature = "manpage"))]
        {
            None
        }
    };

    Ok(Cli {
        name: config.name.clone(),
        version: config.version.clone(),
        description: config.description.clone(),
        plugins: state.plugins.clone(),
        compiled,
        completion_renderer,
        manpage_renderer,
        parse_before: state.parse_hooks.before.clone(),
        parse_after: state.parse_hooks.after.clone(),
    })
}

/// Hidden commands that expose the renderers at runtime.
///
/// They are ordinary commands, so they appear in completion and can be
/// replaced by declaring one with the same name. Mirrors the TS full
/// build's `builtinCommands`, gated on the same features.
fn builtin_commands() -> Vec<(String, Command)> {
    #[allow(unused_mut)]
    let mut commands = Vec::new();
    #[cfg(feature = "completion")]
    commands.push((
        "completion".to_string(),
        Command::new()
            .hidden(true)
            .description("print a shell completion script")
            .arg(
                "shell",
                crate::arg::positional().choices(&["bash", "zsh", "fish", "powershell"]),
            )
            .run(|ctx| {
                let Some(render) = &ctx.completion else {
                    return Ok(1);
                };
                let shell = match ctx.values.get_str("shell").unwrap_or_default() {
                    "bash" => Shell::Bash,
                    "zsh" => Shell::Zsh,
                    "fish" => Shell::Fish,
                    _ => Shell::Powershell,
                };
                ctx.io.stdout(&render(shell));
                Ok(0)
            }),
    ));
    #[cfg(feature = "manpage")]
    commands.push((
        "manpage".to_string(),
        Command::new()
            .hidden(true)
            .description("print the manpage")
            .run(|ctx| {
                let Some(render) = &ctx.manpage else {
                    return Ok(1);
                };
                match render(&ManpageOptions::default()) {
                    Ok(text) => {
                        ctx.io.stdout(&text);
                        Ok(0)
                    }
                    Err(message) => Err(Box::new(crate::errors::UsageError::new(message))),
                }
            }),
    ));
    commands
}

/// Validate a declaration and turn it into a runnable CLI.
///
/// This is the bare entry point: no completion or manpage rendering. Use the
/// full feature's `define_cli` for those.
pub fn define_cli(config: CliConfig) -> Result<Cli, DefineError> {
    create_cli(config, CliExtensions::default())
}

/// Run a CLI and apply its exit code to the process.
///
/// The code becomes the process exit code through `ExitCode` rather than
/// `process::exit`, so buffered output still flushes.
pub fn main(cli: &Cli, argv: &[String]) -> ExitCode {
    let code = cli.run_default(argv);
    ExitCode::from(code.clamp(0, 255) as u8)
}

type BoxError = Box<dyn Error + Send + Sync>;

fn as_static<'a>(error: &'a BoxError) -> &'a (dyn Error + 'static) {
    &**error as &(dyn Error + 'static)
}

#[allow(clippy::too_many_arguments)]
fn run_cli(
    compiled: &CompiledCli,
    argv: &[String],
    io: &dyn Io,
    parse_before: &[crate::plugin::BeforeParseFn],
    parse_after: &[crate::plugin::AfterParseFn],
    completion_renderer: Option<&Arc<dyn Fn(&CompiledCli, Shell) -> String + Send + Sync>>,
    manpage_renderer: Option<
        &Arc<dyn Fn(&CompiledCli, &ManpageOptions) -> Result<String, String> + Send + Sync>,
    >,
) -> i32 {
    let painter = create_painter(io.color());
    let root = &compiled.root;

    // The default error report, shared by pre-parse and parse/run failures.
    let report = |error: &BoxError| -> i32 {
        if let Some(on_error) = &compiled.hooks.on_error {
            if let Some(code) = on_error(as_static(error), io) {
                return code;
            }
        }
        let message = sanitize(&error.to_string());
        io.stderr(&format!("{} {}\n", painter.red("✗"), message));

        let usage_hint = if error.is::<UsageError>() {
            error
                .downcast_ref::<UsageError>()
                .and_then(|e| e.hint.clone())
        } else if error.is::<crate::errors::UnknownOptionError>()
            || error.is::<crate::errors::UnknownCommandError>()
            || error.is::<crate::errors::InvalidValueError>()
        {
            None
        } else {
            return exit_code_of(as_static(error));
        };
        let hint = usage_hint.unwrap_or_else(|| root.messages.usage_hint_text(&compiled.name));
        io.stderr(&format!("{}\n", painter.dim(&sanitize(&hint))));
        exit_code_of(as_static(error))
    };

    let print_help = |path: &[String]| -> Result<(), BoxError> {
        let text = render_help(compiled, path, &painter, io.columns().map(usize::from))?;
        io.stdout(&format!("{text}\n"));
        Ok(())
    };

    // beforeParse hooks.
    let mut effective_argv: Vec<String> = argv.to_vec();
    if !parse_before.is_empty() {
        let mut current = argv.to_vec();
        for hook in parse_before {
            match hook(current.clone(), io) {
                Ok(Some(next)) => current = next,
                Ok(None) => {}
                Err(error) => {
                    // The completion protocol must never fail the shell.
                    if argv.first().map(String::as_str) == Some("__complete") {
                        return 0;
                    }
                    return report(&error);
                }
            }
        }
        effective_argv = current;
    }

    // `__complete` is the protocol the generated shell scripts call back into.
    if effective_argv.first().map(String::as_str) == Some("__complete") {
        let words: Vec<String> = effective_argv.iter().skip(1).cloned().collect();
        let current = words.last().cloned().unwrap_or_default();
        let head: Vec<String> = words
            .iter()
            .take(words.len().saturating_sub(1))
            .cloned()
            .collect();
        let path = resolve_path(root, &tokenize(&head));
        if let Some(provider) = &compiled.complete {
            let context = crate::command::CompletionContext {
                words,
                current,
                path,
            };
            if let Ok(candidates) = provider(&context) {
                for candidate in candidates {
                    io.stdout(&format!("{candidate}\n"));
                }
            }
        }
        return 0;
    }

    // `help <command>` is a routing shortcut, not a command the tree owns.
    // (Only the root is handled here; nested groups handle it during the walk.)
    if effective_argv.first().map(String::as_str) == Some("help")
        && !root.children.contains_key("help")
    {
        let mut target: Vec<String> = Vec::new();
        for token in effective_argv.iter().skip(1) {
            if token == "--" || token.starts_with('-') {
                break;
            }
            target.push(token.clone());
        }
        return match print_help(&target) {
            Ok(()) => 0,
            Err(error) => report(&error),
        };
    }

    let mut parsed = match parse_argv(root, &effective_argv, io.env()) {
        Ok(parsed) => parsed,
        Err(error) => return report(&error),
    };

    if !parse_after.is_empty() {
        // `node` and `helpPath` stay the parser's: a plugin may rewrite what
        // the invocation carries, not which command it resolved to.
        let saved_help_path = parsed.help_path.clone();
        let mut invocation = ParsedInvocation {
            path: parsed.path.clone(),
            values: parsed.values.clone(),
            positionals: parsed.positionals.clone(),
            rest: parsed.rest.clone(),
            passthrough: parsed.passthrough.clone(),
            help: parsed.help,
            version: parsed.version,
            deprecations: parsed.deprecations.clone(),
        };
        for hook in parse_after {
            match hook(&invocation, io) {
                Ok(Some(replaced)) => invocation = replaced,
                Ok(None) => {}
                Err(error) => return report(&error),
            }
        }
        parsed.path = invocation.path;
        parsed.values = invocation.values;
        parsed.positionals = invocation.positionals;
        parsed.rest = invocation.rest;
        parsed.passthrough = invocation.passthrough;
        parsed.help = invocation.help;
        parsed.version = invocation.version;
        parsed.deprecations = invocation.deprecations;
        parsed.help_path = saved_help_path;
    }

    if parsed.help {
        let path = parsed
            .help_path
            .clone()
            .unwrap_or_else(|| parsed.path.clone());
        return match print_help(&path) {
            Ok(()) => 0,
            Err(error) => report(&error),
        };
    }

    if parsed.version {
        io.stdout(&format!("{}\n", compiled.version.as_deref().unwrap_or("")));
        return 0;
    }

    for warning in &parsed.deprecations {
        io.stderr(&format!(
            "{} {}\n",
            painter.yellow("warning:"),
            sanitize(warning)
        ));
    }

    let Some(run) = parsed.node.run.clone() else {
        // A group, or the root: help goes to stderr and the code is 1.
        return match render_help(compiled, &parsed.path, &painter, None) {
            Ok(text) => {
                io.stderr(&format!("{text}\n"));
                1
            }
            Err(error) => {
                let boxed: BoxError = Box::new(error);
                report(&boxed)
            }
        };
    };

    let cli_info = CliInfo {
        name: compiled.name.clone(),
        version: compiled.version.clone(),
        description: compiled.description_from_root(),
    };

    let completion_ctx: Option<Arc<dyn Fn(Shell) -> String + Send + Sync>> = completion_renderer
        .map(|renderer| {
            let renderer = renderer.clone();
            let compiled_ref: &CompiledCli = compiled;
            Arc::new(move |shell: Shell| renderer(compiled_ref, shell))
                as Arc<dyn Fn(Shell) -> String + Send + Sync>
        });
    let manpage_ctx: Option<Arc<dyn Fn(&ManpageOptions) -> Result<String, String> + Send + Sync>> =
        manpage_renderer.map(|renderer| {
            let renderer = renderer.clone();
            let compiled_ref: &CompiledCli = compiled;
            Arc::new(move |options: &ManpageOptions| renderer(compiled_ref, options))
                as Arc<dyn Fn(&ManpageOptions) -> Result<String, String> + Send + Sync>
        });

    let context = RunContext {
        values: &parsed.values,
        positionals: &parsed.positionals,
        rest: &parsed.rest,
        passthrough: &parsed.passthrough,
        path: &parsed.path,
        io,
        cli: cli_info,
        completion: completion_ctx,
        manpage: manpage_ctx,
    };

    if let Some(before_run) = &compiled.hooks.before_run {
        if let Err(error) = before_run(&context) {
            return report(&error);
        }
    }

    let mut outcome = RunOutcome::default();
    let run_result = run(&context);
    match &run_result {
        Ok(code) => outcome.result = Some(*code),
        Err(error) => outcome.error = Some(error.to_string()),
    }

    // `afterRun` is the cleanup counterpart of `beforeRun`, so it runs even
    // when the command itself throws, with the outcome it threw for.
    let after_result = match &compiled.hooks.after_run {
        Some(hook) => hook(&context, &outcome),
        None => Ok(()),
    };
    if let Err(error) = after_result {
        return report(&error);
    }

    match run_result {
        Ok(code) => code,
        Err(error) => report(&error),
    }
}

trait DescriptionFromRoot {
    fn description_from_root(&self) -> Option<String>;
}

impl DescriptionFromRoot for CompiledCli {
    fn description_from_root(&self) -> Option<String> {
        self.root.description.clone()
    }
}

// Keep `RealIo` referenced from the public surface docs.
#[allow(dead_code)]
fn _real_io_type(_: RealIo) {}
