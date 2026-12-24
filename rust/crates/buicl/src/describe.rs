//! Read-only views over a compiled tree.
//!
//! Help, manpage and completion describe the same tree in different syntax;
//! the facts they share live here, so each renderer only formats.

use crate::arg::ArgSpec;
use crate::compile::{ArgEntry, CompiledNode};

/// Description shown wherever the implicit `help` command is rendered.
pub const HELP_COMMAND_DESCRIPTION: &str = "show help for a command";

/// True when a positional may be omitted.
///
/// A repeated positional is optional unless it is required; a single one is
/// optional when it has a default or is explicitly not required.
pub fn is_optional_positional(spec: &ArgSpec) -> bool {
    if spec.multiple {
        spec.required != Some(true)
    } else {
        spec.required == Some(false) || spec.default.is_some()
    }
}

/// Children in declaration order, optionally including hidden ones.
pub fn visible_children(node: &CompiledNode, include_hidden: bool) -> Vec<&CompiledNode> {
    node.child_list
        .iter()
        .filter(|child| include_hidden || !child.hidden)
        .collect()
}

/// Options in an argument table, in declaration order; positionals are dropped.
pub fn option_entries(args: &[ArgEntry]) -> Vec<&ArgEntry> {
    args.iter().filter(|e| !e.spec.is_positional()).collect()
}

/// True when `help <command>` is accepted even though no such child exists.
pub fn has_implicit_help(node: &CompiledNode) -> bool {
    !node.children.is_empty() && !node.children.contains_key("help")
}
