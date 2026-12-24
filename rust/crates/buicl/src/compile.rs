//! Turning a declaration into a compiled tree.
//!
//! Validation lives in `validate.rs`; this module only indexes what survived.
//! The result is the shape the parser, help renderer and completion
//! generator read, with every lookup they need precomputed. Argument entries
//! carry a stable `id` so the parser can tell inherited/globals/builtin specs
//! (shared by reference in TS) apart from a command's own specs.

use std::collections::HashMap;

use crate::arg::{ArgKind, ArgSpec};
use crate::command::{Command, Commands, CompletionProvider, Hooks, RunFn};
use crate::messages::Messages;
use crate::util::kebab;
use crate::validate::{
    assert_child_name_available, assert_no_positionals, validate_args, validate_child_declaration,
    validate_cli_name, validate_combined, validate_global_args, validate_positional_scope,
    ScopeTable,
};

/// One argument in a compiled scope, with its stable identity.
#[derive(Clone)]
pub struct ArgEntry {
    pub key: String,
    pub spec: ArgSpec,
    pub id: u64,
}

/// One level of the command tree, fully indexed for parsing and help.
pub struct CompiledNode {
    pub key: String,
    /// Canonical name first, then aliases.
    pub names: Vec<String>,
    pub description: Option<String>,
    pub hidden: bool,
    pub passthrough: bool,
    pub deprecated: Option<crate::arg::Deprecated>,
    /// Root only: the command a bare invocation dispatches to.
    pub default_command: Option<String>,
    /// Arguments declared by this command alone; globals and builtins excluded.
    pub own_args: Vec<ArgEntry>,
    /// Options inherited from ancestor commands.
    pub inherited_args: Vec<ArgEntry>,
    /// Every argument in scope: builtins, inherited, own and globals.
    pub args: Vec<ArgEntry>,
    /// Long name -> index into `args`.
    pub longs: HashMap<String, usize>,
    /// Short char -> index into `args`.
    pub shorts: HashMap<char, usize>,
    /// Indices into `args`, in declaration order.
    pub positionals: Vec<usize>,
    /// Every child name and alias -> index into `child_list`.
    pub children: HashMap<String, usize>,
    /// Children in declaration order, each once.
    pub child_list: Vec<CompiledNode>,
    pub examples: Vec<(String, String)>,
    pub run: Option<RunFn>,
    pub messages: Messages,
}

impl ArgEntry {
    pub fn cloned(&self) -> ArgEntry {
        ArgEntry {
            key: self.key.clone(),
            spec: self.spec.clone(),
            id: self.id,
        }
    }
}

impl CompiledNode {
    pub fn arg(&self, key: &str) -> Option<&ArgEntry> {
        self.args.iter().find(|e| e.key == key)
    }

    pub fn long_entry(&self, name: &str) -> Option<&ArgEntry> {
        self.longs.get(name).map(|&i| &self.args[i])
    }

    pub fn short_entry(&self, ch: char) -> Option<&ArgEntry> {
        self.shorts.get(&ch).map(|&i| &self.args[i])
    }

    pub fn child(&self, name: &str) -> Option<&CompiledNode> {
        self.children.get(name).map(|&i| &self.child_list[i])
    }
}

/// The compiled root, with the CLI-wide settings.
pub struct CompiledCli {
    pub root: CompiledNode,
    /// The program name, also the root's key.
    pub name: String,
    pub version: Option<String>,
    pub footer: Vec<String>,
    pub hooks: Hooks,
    pub complete: Option<CompletionProvider>,
    /// Options shared by every command.
    pub global_args: Vec<ArgEntry>,
}

/// A declaration whose plugins have already been applied.
pub struct CompileConfig {
    pub name: String,
    pub version: Option<String>,
    pub description: Option<String>,
    pub examples: Vec<(String, String)>,
    pub globals: Vec<(String, ArgSpec)>,
    pub commands: Vec<(String, Command)>,
    pub run: Option<RunFn>,
    pub default_command: Option<String>,
    pub hooks: Hooks,
    pub complete: Option<CompletionProvider>,
    pub footer: Vec<String>,
    pub messages: Messages,
}

struct Compiler {
    next_id: u64,
    globals: Vec<ArgEntry>,
    builtins: Vec<ArgEntry>,
}

impl Compiler {
    fn fresh_id(&mut self) -> u64 {
        let id = self.next_id;
        self.next_id += 1;
        id
    }

    fn entries(&mut self, args: &[(String, ArgSpec)]) -> Vec<ArgEntry> {
        args.iter()
            .map(|(key, spec)| ArgEntry {
                key: key.clone(),
                spec: spec.clone(),
                id: self.fresh_id(),
            })
            .collect()
    }
}

/// `--help` at every level, and `--version` only when the CLI declares one.
fn builtin_specs(has_version: bool) -> Vec<(String, ArgSpec)> {
    let mut help = ArgSpec::new(ArgKind::Boolean);
    help.short = Some('h');
    help.description = Some("show help".to_string());
    help.negatable = false;
    let mut specs = vec![("help".to_string(), help)];
    if has_version {
        let mut version = ArgSpec::new(ArgKind::Boolean);
        version.short = Some('V');
        version.description = Some("print the version".to_string());
        version.negatable = false;
        specs.push(("version".to_string(), version));
    }
    specs
}

fn plain(entries: &[ArgEntry]) -> Vec<(String, ArgSpec)> {
    entries
        .iter()
        .map(|e| (e.key.clone(), e.spec.clone()))
        .collect()
}

/// Insert-replace merge matching JS object spread key order.
fn merge_entries(parts: &[&[ArgEntry]]) -> Vec<ArgEntry> {
    let mut out: Vec<ArgEntry> = Vec::new();
    for part in parts {
        for entry in part.iter() {
            if let Some(existing) = out.iter_mut().find(|e| e.key == entry.key) {
                *existing = entry.clone();
            } else {
                out.push(entry.clone());
            }
        }
    }
    out
}

struct NodeInput {
    description: Option<String>,
    examples: Vec<(String, String)>,
    run: Option<RunFn>,
    passthrough: bool,
    hidden: bool,
    deprecated: Option<crate::arg::Deprecated>,
    own_args: Vec<(String, ArgSpec)>,
    commands: Option<Commands>,
}

fn compile_node(
    compiler: &mut Compiler,
    key: &str,
    names: Vec<String>,
    input: NodeInput,
    inherited: Vec<ArgEntry>,
    messages: &Messages,
) -> Result<CompiledNode, String> {
    let where_ = if names.len() > 1 {
        format!("command '{}'", names[0])
    } else {
        format!("command '{key}'")
    };

    validate_args(&input.own_args, &where_)?;
    let own_entries = compiler.entries(&input.own_args);
    validate_combined(
        &[
            ScopeTable {
                origin: "inherited",
                args: &plain(&inherited),
            },
            ScopeTable {
                origin: "global",
                args: &plain(&compiler.globals.clone()),
            },
            ScopeTable {
                origin: "command",
                args: &input.own_args,
            },
        ],
        &where_,
    )?;

    let args = merge_entries(&[
        &compiler.builtins.clone(),
        &inherited,
        &own_entries,
        &compiler.globals.clone(),
    ]);

    let child_inherited = merge_entries(&[&inherited, &own_entries]);

    let child_commands: Vec<(String, Command)> = match &input.commands {
        None => Vec::new(),
        Some(Commands::Map(map)) => map.clone(),
        Some(Commands::Builder(builder)) => {
            let plain_inherited = plain(&child_inherited);
            assert_no_positionals(&plain_inherited, "inherited")?;
            builder(&plain_inherited)
        }
    };

    let mut children: HashMap<String, usize> = HashMap::new();
    let mut child_list: Vec<CompiledNode> = Vec::new();
    let mut sibling_keys: HashMap<String, String> = HashMap::new();

    for (child_key, child_command) in &child_commands {
        validate_child_declaration(child_key, &child_command.aliases, &where_)?;
        let mut child_names = vec![child_key.clone()];
        child_names.extend(child_command.aliases.iter().cloned());
        let child = compile_node(
            compiler,
            child_key,
            child_names,
            NodeInput {
                description: child_command.description.clone(),
                examples: child_command.examples.clone(),
                run: child_command.run.clone(),
                passthrough: child_command.passthrough,
                hidden: child_command.hidden,
                deprecated: child_command.deprecated.clone(),
                own_args: child_command.args.clone(),
                commands: child_command.commands.clone(),
            },
            child_inherited.clone(),
            messages,
        )?;
        assert_child_name_available(&sibling_keys, &child.names.clone(), &where_)?;
        for name in &child.names {
            children.insert(name.clone(), child_list.len());
            sibling_keys.insert(name.clone(), child.key.clone());
        }
        child_list.push(child);
    }

    // Index args/positionals after children are built (indexes into `args`).
    let mut longs: HashMap<String, usize> = HashMap::new();
    let mut shorts: HashMap<char, usize> = HashMap::new();
    let mut positionals: Vec<usize> = Vec::new();
    for (idx, entry) in args.iter().enumerate() {
        if entry.spec.is_positional() {
            positionals.push(idx);
            continue;
        }
        longs.insert(kebab(&entry.key), idx);
        if let Some(short) = entry.spec.short {
            shorts.insert(short, idx);
        }
    }

    validate_positional_scope(child_list.len(), positionals.len(), &where_)?;

    Ok(CompiledNode {
        key: key.to_string(),
        names,
        description: input.description,
        hidden: input.hidden,
        passthrough: input.passthrough,
        deprecated: input.deprecated,
        default_command: None,
        own_args: own_entries,
        inherited_args: inherited,
        args,
        longs,
        shorts,
        positionals,
        children,
        child_list,
        examples: input.examples,
        run: input.run,
        messages: messages.clone(),
    })
}

/// Compile a CLI declaration, validating it on the way.
pub fn compile_cli(config: CompileConfig) -> Result<CompiledCli, String> {
    validate_cli_name(&config.name)?;

    if config.run.is_some() && config.default_command.is_some() {
        return Err("buicl: 'run' and 'defaultCommand' cannot be combined".to_string());
    }

    validate_global_args(&config.globals)?;

    let mut compiler = Compiler {
        next_id: 1,
        globals: Vec::new(),
        builtins: Vec::new(),
    };
    let global_entries = compiler.entries(&config.globals.clone());
    compiler.globals = global_entries;
    let builtin_input = builtin_specs(config.version.is_some());
    compiler.builtins = compiler.entries(&builtin_input);

    let root_input = NodeInput {
        description: config.description.clone(),
        examples: config.examples.clone(),
        run: config.run.clone(),
        passthrough: false,
        hidden: false,
        deprecated: None,
        own_args: Vec::new(),
        commands: Some(Commands::Map(config.commands.clone())),
    };

    let mut root = compile_node(
        &mut compiler,
        &config.name,
        vec![config.name.clone()],
        root_input,
        Vec::new(),
        &config.messages,
    )?;

    if let Some(default) = &config.default_command {
        if !root.children.contains_key(default) {
            return Err(format!("buicl: default command '{default}' does not exist"));
        }
        root.default_command = Some(default.clone());
    }

    let global_args = compiler.globals.clone();
    Ok(CompiledCli {
        root,
        name: config.name,
        version: config.version,
        footer: config.footer,
        hooks: config.hooks,
        complete: config.complete,
        global_args,
    })
}
