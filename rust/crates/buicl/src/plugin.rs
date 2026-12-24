//! Plugins: declaration contributions plus argument-level hooks.
//!
//! A plugin is a plain value the CLI author assembles into a list. Nothing is
//! loaded dynamically, so the core still never touches the filesystem.

use std::any::Any;
use std::collections::HashMap;
use std::error::Error;
use std::sync::Arc;

use crate::arg::{ArgSpec, Deprecated, Values};
use crate::cli::CliConfig;
use crate::command::{
    AfterRunFn, Command, CompletionProvider, HookFn, Hooks, ManpageOptions, OnErrorFn,
};
use crate::compile::{CompiledCli, CompiledNode};
use crate::io::Io;
use crate::messages::PartialMessages;

/// The view of one parse that plugins may inspect and replace.
#[derive(Clone)]
pub struct ParsedInvocation {
    /// Resolved command path; empty for the root. Presentation metadata:
    /// replacing it changes what `RunContext.path` reports, not which command runs.
    pub path: Vec<String>,
    pub values: Values,
    pub positionals: Vec<String>,
    /// Everything after `--`.
    pub rest: Vec<String>,
    /// Unknown option tokens accepted by a `passthrough` command.
    pub passthrough: Vec<String>,
    pub help: bool,
    pub version: bool,
    pub deprecations: Vec<String>,
}

/// One command in the compiled tree, as a plugin sees it.
pub struct PluginCommandInfo {
    pub path: Vec<String>,
    pub description: Option<String>,
    /// Names after the canonical one, as the parser indexes them.
    pub aliases: Vec<String>,
    pub hidden: bool,
    pub deprecated: Option<Deprecated>,
    pub examples: Vec<(String, String)>,
    /// Whether the command has a `run` function; groups and the bare root do not.
    pub has_run: bool,
    /// Every argument in scope: builtins, inherited, the command's own and globals.
    pub args: Vec<(String, ArgSpec)>,
}

/// The compiled CLI, projected for plugin validators and renderers.
pub struct PluginCliInfo {
    pub name: String,
    pub version: Option<String>,
    pub description: Option<String>,
    /// CLI-wide options, including plugin-contributed ones.
    pub globals: Vec<(String, ArgSpec)>,
    /// Every command, root first, in declaration order.
    pub commands: Vec<PluginCommandInfo>,
    pub footer: Vec<String>,
    pub default_command: Option<String>,
    pub examples: Vec<(String, String)>,
}

/// Context handed to a plugin's `setup`.
pub struct PluginSetup {
    /// The declaration as written, before any plugin touches it (projected).
    pub cli_name: String,
    pub version: Option<String>,
    pub description: Option<String>,
    pub globals: Vec<(String, ArgSpec)>,
    pub footer: Vec<String>,
    pub examples: Vec<(String, String)>,
    pub default_command: Option<String>,
    settings: Option<Arc<dyn Any + Send + Sync>>,
}

impl PluginSetup {
    /// This plugin's section of the application settings, downcast.
    pub fn settings<T: Any>(&self) -> Option<&T> {
        self.settings.as_ref().and_then(|s| s.downcast_ref::<T>())
    }

    pub fn settings_any(&self) -> Option<&(dyn Any + Send + Sync)> {
        self.settings.as_deref()
    }
}

pub type BeforeParseFn = Arc<
    dyn Fn(Vec<String>, &dyn Io) -> Result<Option<Vec<String>>, Box<dyn Error + Send + Sync>>
        + Send
        + Sync,
>;
pub type AfterParseFn = Arc<
    dyn Fn(
            &ParsedInvocation,
            &dyn Io,
        ) -> Result<Option<ParsedInvocation>, Box<dyn Error + Send + Sync>>
        + Send
        + Sync,
>;
pub type PluginManpageFn = Arc<dyn Fn(&PluginCliInfo, &ManpageOptions) -> String + Send + Sync>;
pub type PluginValidatorFn = Arc<dyn Fn(&PluginCliInfo) -> Result<(), String> + Send + Sync>;

/// Lifecycle and argument hooks a plugin contributes to every invocation.
#[derive(Clone, Default)]
pub struct RuntimeHooks {
    pub before_run: Option<HookFn>,
    pub after_run: Option<AfterRunFn>,
    pub on_error: Option<OnErrorFn>,
    /// Rewrite `argv` before it is parsed. Return `None` to keep it.
    pub before_parse: Option<BeforeParseFn>,
    /// Inspect or replace the parse result.
    pub after_parse: Option<AfterParseFn>,
}

impl RuntimeHooks {
    pub fn new() -> Self {
        RuntimeHooks::default()
    }

    pub fn before_parse<F>(mut self, hook: F) -> Self
    where
        F: Fn(Vec<String>, &dyn Io) -> Result<Option<Vec<String>>, Box<dyn Error + Send + Sync>>
            + Send
            + Sync
            + 'static,
    {
        self.before_parse = Some(Arc::new(hook));
        self
    }

    pub fn after_parse<F>(mut self, hook: F) -> Self
    where
        F: Fn(
                &ParsedInvocation,
                &dyn Io,
            ) -> Result<Option<ParsedInvocation>, Box<dyn Error + Send + Sync>>
            + Send
            + Sync
            + 'static,
    {
        self.after_parse = Some(Arc::new(hook));
        self
    }
}

/// What a plugin adds to the declaration at definition time.
#[derive(Clone, Default)]
pub struct PluginContribution {
    /// Extra global options. A key collision with another table is an error.
    pub globals: Vec<(String, ArgSpec)>,
    /// Extra commands. Between plugins a later one wins; the declaration's
    /// own command wins over all of them.
    pub commands: Vec<(String, Command)>,
    /// Message overrides, merged key by key over the CLI's own.
    pub messages: Option<PartialMessages>,
    /// Extra footer lines, appended to the CLI's own.
    pub footer: Vec<String>,
    /// Completion provider chained after the CLI's own.
    pub complete: Option<CompletionProvider>,
    /// Manpage renderer. The last contribution wins over earlier ones.
    pub manpage: Option<PluginManpageFn>,
    /// Definition-time check of the compiled CLI; `Err` rejects it.
    pub validate: Option<PluginValidatorFn>,
    /// Runtime hooks contributed by `setup`.
    pub runtime: Option<RuntimeHooks>,
}

impl PluginContribution {
    pub fn new() -> Self {
        PluginContribution::default()
    }

    pub fn global(mut self, name: impl Into<String>, spec: impl Into<ArgSpec>) -> Self {
        self.globals.push((name.into(), spec.into()));
        self
    }

    pub fn command(mut self, name: impl Into<String>, command: Command) -> Self {
        self.commands.push((name.into(), command));
        self
    }
}

/// A declaration extension plus optional runtime hooks.
#[derive(Clone)]
pub struct Plugin {
    /// Unique name; also the key under `pluginSettings`.
    pub name: String,
    /// Names of plugins that must be declared before this one.
    pub requires: Vec<String>,
    pub setup:
        Option<Arc<dyn Fn(&PluginSetup) -> Result<PluginContribution, String> + Send + Sync>>,
    pub runtime: Option<RuntimeHooks>,
}

impl Plugin {
    pub fn new(name: impl Into<String>) -> Self {
        Plugin {
            name: name.into(),
            requires: Vec::new(),
            setup: None,
            runtime: None,
        }
    }

    pub fn requires(mut self, names: &[&str]) -> Self {
        self.requires = names.iter().map(|n| n.to_string()).collect();
        self
    }

    pub fn setup<F>(mut self, setup: F) -> Self
    where
        F: Fn(&PluginSetup) -> Result<PluginContribution, String> + Send + Sync + 'static,
    {
        self.setup = Some(Arc::new(setup));
        self
    }

    /// `setup` with typed settings: the closure also receives the plugin's
    /// settings section downcast to `S` (`None` when none were supplied).
    pub fn setup_typed<S, F>(mut self, setup: F) -> Self
    where
        S: Any + Send + Sync + 'static,
        F: Fn(&PluginSetup, Option<&S>) -> Result<PluginContribution, String>
            + Send
            + Sync
            + 'static,
    {
        self.setup = Some(Arc::new(move |ctx: &PluginSetup| {
            setup(ctx, ctx.settings::<S>())
        }));
        self
    }

    pub fn runtime(mut self, runtime: RuntimeHooks) -> Self {
        self.runtime = Some(runtime);
        self
    }
}

/// Declare a plugin; plain [`Plugin::new`] chains are enough, this helper
/// exists so call sites read like the TS `definePlugin`.
pub fn define_plugin(name: impl Into<String>) -> Plugin {
    Plugin::new(name)
}

/// Chain completion providers.
///
/// Candidates keep provider order and are de-duplicated; a provider that
/// fails is skipped so the others still contribute. Completion is
/// best-effort by design, and `run` swallows its errors anyway.
pub fn compose_completion(providers: Vec<CompletionProvider>) -> CompletionProvider {
    Arc::new(move |context| {
        let mut candidates: Vec<String> = Vec::new();
        for provider in &providers {
            if let Ok(list) = provider(context) {
                for candidate in list {
                    if !candidates.contains(&candidate) {
                        candidates.push(candidate);
                    }
                }
            }
        }
        Ok(candidates)
    })
}

fn failure(name: &str, error: &str) -> String {
    format!("buicl: plugin '{name}': {error}")
}

fn compose_hooks(app: Option<Hooks>, runtimes: Vec<RuntimeHooks>) -> Option<Hooks> {
    if app.is_none() && runtimes.is_empty() {
        return None;
    }
    let app_hooks = app.unwrap_or_default();

    let before = {
        let runtimes = runtimes.clone();
        let app_before = app_hooks.before_run.clone();
        let hook: HookFn = Arc::new(move |ctx| {
            if let Some(hook) = &app_before {
                hook(ctx)?;
            }
            for runtime in &runtimes {
                if let Some(hook) = &runtime.before_run {
                    hook(ctx)?;
                }
            }
            Ok(())
        });
        Some(hook)
    };

    let after = {
        let runtimes = runtimes.clone();
        let app_after = app_hooks.after_run.clone();
        let hook: AfterRunFn = Arc::new(move |ctx, outcome| {
            let mut first_error: Option<Box<dyn Error + Send + Sync>> = None;
            for runtime in runtimes.iter().rev() {
                if let Some(hook) = &runtime.after_run {
                    if let Err(e) = hook(ctx, outcome) {
                        if first_error.is_none() {
                            first_error = Some(e);
                        }
                    }
                }
            }
            if let Some(hook) = &app_after {
                if let Err(e) = hook(ctx, outcome) {
                    if first_error.is_none() {
                        first_error = Some(e);
                    }
                }
            }
            match first_error {
                Some(e) => Err(e),
                None => Ok(()),
            }
        });
        Some(hook)
    };

    let on_error = {
        let runtimes = runtimes.clone();
        let app_on_error = app_hooks.on_error.clone();
        let hook: OnErrorFn = Arc::new(move |error, io| {
            if let Some(hook) = &app_on_error {
                if let Some(code) = hook(error, io) {
                    return Some(code);
                }
            }
            for runtime in &runtimes {
                if let Some(hook) = &runtime.on_error {
                    if let Some(code) = hook(error, io) {
                        return Some(code);
                    }
                }
            }
            None
        });
        Some(hook)
    };

    Some(Hooks {
        before_run: before,
        after_run: after,
        on_error,
    })
}

/// Composed argument-level hooks, in application order.
#[derive(Default)]
pub struct ParseHooks {
    pub before: Vec<BeforeParseFn>,
    pub after: Vec<AfterParseFn>,
}

fn compose_parse_hooks(runtimes: &[RuntimeHooks]) -> ParseHooks {
    let mut hooks = ParseHooks::default();
    for runtime in runtimes {
        if let Some(hook) = &runtime.before_parse {
            hooks.before.push(hook.clone());
        }
        if let Some(hook) = &runtime.after_parse {
            hooks.after.push(hook.clone());
        }
    }
    hooks
}

/// The result of applying every plugin to a declaration.
pub struct PluginState {
    pub globals: Vec<(String, ArgSpec)>,
    pub commands: Vec<(String, Command)>,
    pub messages: PartialMessages,
    pub footer: Vec<String>,
    pub complete: Option<CompletionProvider>,
    pub hooks: Option<Hooks>,
    pub plugins: Vec<String>,
    pub parse_hooks: ParseHooks,
    pub validators: Vec<(String, PluginValidatorFn)>,
    pub manpage: Option<PluginManpageFn>,
}

fn upsert_command(map: &mut Vec<(String, Command)>, name: String, command: Command) {
    if let Some(existing) = map.iter_mut().find(|(k, _)| *k == name) {
        existing.1 = command;
    } else {
        map.push((name, command));
    }
}

/// Apply every plugin to a declaration.
///
/// Plugins run in list order. Globals, duplicate plugin names and
/// requirements on a plugin that was not declared earlier are rejected
/// here; argument-table collisions are left to the compiler.
pub fn apply_plugins(
    config: &CliConfig,
    settings: &HashMap<String, Arc<dyn Any + Send + Sync>>,
) -> Result<PluginState, String> {
    let mut globals: Vec<(String, ArgSpec)> = config.globals.clone();
    let mut commands: Vec<(String, Command)> = Vec::new();
    let mut messages = config.messages.clone().unwrap_or_default();
    let mut footer: Vec<String> = config.footer.clone();
    let mut completions: Vec<CompletionProvider> = Vec::new();
    let mut validators: Vec<(String, PluginValidatorFn)> = Vec::new();
    let mut runtimes: Vec<RuntimeHooks> = Vec::new();
    let mut names: Vec<String> = Vec::new();
    let mut manpage: Option<PluginManpageFn> = None;

    if let Some(complete) = &config.complete {
        completions.push(complete.clone());
    }

    for plugin in &config.plugins {
        if names.contains(&plugin.name) {
            return Err(format!(
                "buicl: plugin '{}' is declared more than once",
                plugin.name
            ));
        }
        for required in &plugin.requires {
            if !names.contains(required) {
                return Err(format!(
                    "buicl: plugin '{}' requires '{required}', which is not declared before it",
                    plugin.name
                ));
            }
        }
        names.push(plugin.name.clone());

        let setup_ctx = PluginSetup {
            cli_name: config.name.clone(),
            version: config.version.clone(),
            description: config.description.clone(),
            globals: config.globals.clone(),
            footer: config.footer.clone(),
            examples: config.examples.clone(),
            default_command: config.default_command.clone(),
            settings: settings.get(&plugin.name).cloned(),
        };

        let contribution: Option<PluginContribution> = match &plugin.setup {
            Some(setup) => match setup(&setup_ctx) {
                Ok(c) => Some(c),
                Err(e) => return Err(failure(&plugin.name, &e)),
            },
            None => None,
        };

        if let Some(runtime) = &plugin.runtime {
            runtimes.push(runtime.clone());
        }
        let Some(contribution) = contribution else {
            continue;
        };

        for (key, spec) in &contribution.globals {
            if globals.iter().any(|(k, _)| k == key) {
                return Err(format!(
                    "buicl: plugin '{}': global option '{key}' is already declared",
                    plugin.name
                ));
            }
            globals.push((key.clone(), spec.clone()));
        }

        for (name, command) in &contribution.commands {
            upsert_command(&mut commands, name.clone(), command.clone());
        }
        if let Some(runtime) = &contribution.runtime {
            runtimes.push(runtime.clone());
        }
        if let Some(partial) = &contribution.messages {
            messages = messages.overlaid_with(partial);
        }
        footer.extend(contribution.footer.iter().cloned());
        if let Some(complete) = &contribution.complete {
            completions.push(complete.clone());
        }
        if let Some(renderer) = &contribution.manpage {
            manpage = Some(renderer.clone());
        }
        if let Some(validate) = &contribution.validate {
            let plugin_name = plugin.name.clone();
            let validate = validate.clone();
            validators.push((
                plugin_name.clone(),
                Arc::new(move |cli| validate(cli).map_err(|e| failure(&plugin_name, &e))),
            ));
        }
    }

    let complete = match completions.len() {
        0 => None,
        1 => completions.into_iter().next(),
        _ => Some(compose_completion(completions)),
    };
    let hooks = compose_hooks(config.hooks.clone(), runtimes.clone());
    let parse_hooks = compose_parse_hooks(&runtimes);

    Ok(PluginState {
        globals,
        commands,
        messages,
        footer,
        complete,
        hooks,
        plugins: names,
        parse_hooks,
        validators,
        manpage,
    })
}

/// Project the compiled tree into the shape plugins may inspect.
pub fn plugin_cli_info(compiled: &CompiledCli) -> PluginCliInfo {
    let mut commands: Vec<PluginCommandInfo> = Vec::new();
    fn walk(node: &CompiledNode, path: Vec<String>, out: &mut Vec<PluginCommandInfo>) {
        out.push(PluginCommandInfo {
            path: path.clone(),
            description: node.description.clone(),
            aliases: node.names.iter().skip(1).cloned().collect(),
            hidden: node.hidden,
            deprecated: node.deprecated.clone(),
            examples: node.examples.clone(),
            has_run: node.run.is_some(),
            args: node
                .args
                .iter()
                .map(|e| (e.key.clone(), e.spec.clone()))
                .collect(),
        });
        for child in &node.child_list {
            let mut child_path = path.clone();
            child_path.push(child.key.clone());
            walk(child, child_path, out);
        }
    }
    walk(&compiled.root, Vec::new(), &mut commands);

    PluginCliInfo {
        name: compiled.name.clone(),
        version: compiled.version.clone(),
        description: compiled.root.description.clone(),
        globals: compiled
            .global_args
            .iter()
            .map(|e| (e.key.clone(), e.spec.clone()))
            .collect(),
        commands,
        footer: compiled.footer.clone(),
        default_command: compiled.root.default_command.clone(),
        examples: compiled.root.examples.clone(),
    }
}
