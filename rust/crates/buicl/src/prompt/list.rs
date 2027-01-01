//! Key-driven list prompts: the filterable list, single `select` and
//! multi `checkbox`, plus their option types and answer parsing.

use std::collections::HashSet;
use std::sync::Arc;

use super::{
    apply_edit, edge_index, is_cancel_key, navigate_index, render_edit, start_edit, window_start,
    EditState, Key, PromptCancelledError, PromptError, PromptResult, PromptSession,
};
// --------------------------------------------------------------- filter list

/// Behaviour of the interactive filter list.
pub struct FilterListConfig {
    pub message: String,
    /// Maximum matches drawn at once.
    pub limit: usize,
    pub matches: Arc<dyn Fn(&str) -> Vec<String> + Send + Sync>,
    /// Hint drawn when nothing matches; return `None` to hide it.
    pub empty_hint: Option<Arc<dyn Fn(&str) -> Option<String> + Send + Sync>>,
    /// Called on Enter with the query and the highlighted match.
    /// Return the answer to accept, or `None` to stay in the list.
    pub accept: Arc<dyn Fn(&str, Option<&str>) -> Option<String> + Send + Sync>,
    /// Called on Tab; return the query to complete to, or `None` to keep it.
    pub complete: Option<Arc<dyn Fn(Option<&str>, &[String]) -> Option<String> + Send + Sync>>,
}

impl<'a> PromptSession<'a> {
    fn draw_choices(
        &mut self,
        message: &str,
        choices: &[String],
        index: usize,
        limit: usize,
        decorate: &dyn Fn(&str, usize) -> String,
        extra: &[String],
    ) -> PromptResult<usize> {
        let start = window_start(index, choices.len(), limit);
        let mut rows: Vec<String> = vec![message.to_string()];
        for (at, choice) in choices.iter().enumerate().skip(start).take(limit) {
            let prefix = if at == index { "❯" } else { " " };
            rows.push(format!("{prefix} {}", decorate(choice, at)));
        }
        if choices.len() > limit {
            rows.push(format!("  … {} more", choices.len() - limit));
        }
        rows.extend(extra.iter().cloned());
        self.render_rows(&rows)
    }

    fn cancel_list(&mut self, drawn: usize, message: &str) -> PromptResult<PromptError> {
        self.finish_list(drawn, &format!("{message} (cancelled)"))?;
        Ok(PromptError::Cancelled(PromptCancelledError::new()))
    }

    /// Run the interactive filter list: typing edits the query, arrows move
    /// the highlight, Tab (when configured) completes and Enter accepts.
    pub fn filter_list(&mut self, config: &FilterListConfig) -> PromptResult<String> {
        let mut edit = start_edit("");
        let mut index = 0usize;
        self.enable_raw();

        let render = |session: &mut PromptSession<'a>,
                      edit: &EditState,
                      index: usize|
         -> PromptResult<usize> {
            let found = (config.matches)(&edit.value);
            let hint = if found.is_empty() {
                config
                    .empty_hint
                    .as_ref()
                    .and_then(|hint| hint(&edit.value))
            } else {
                None
            };
            let start = window_start(index, found.len(), config.limit);
            let mut rows: Vec<String> = vec![format!("{} {}", config.message, render_edit(edit))];
            for (at, choice) in found.iter().enumerate().skip(start).take(config.limit) {
                rows.push(format!(
                    "{} {}",
                    if at == index { "❯" } else { " " },
                    choice
                ));
            }
            if let Some(hint) = hint {
                rows.push(hint);
            }
            if found.len() > config.limit {
                rows.push(format!("  … {} more", found.len() - config.limit));
            }
            session.render_rows(&rows)
        };

        let mut drawn = render(self, &edit, index)?;
        loop {
            let key = match self.next_key() {
                Ok(Some(key)) => key,
                Ok(None) => {
                    self.disable_raw();
                    return Err(self.cancel_list(drawn, &config.message)?);
                }
                Err(error) => {
                    self.disable_raw();
                    return Err(error);
                }
            };
            if is_cancel_key(&key) {
                self.disable_raw();
                return Err(self.cancel_list(drawn, &config.message)?);
            }
            if key == Key::Enter {
                let found = (config.matches)(&edit.value);
                let highlighted = found.get(index).map(String::as_str);
                if let Some(answer) = (config.accept)(&edit.value, highlighted) {
                    self.disable_raw();
                    self.finish_list(drawn, &format!("{} {}", config.message, answer))?;
                    return Ok(answer);
                }
                continue;
            }
            if key == Key::Tab {
                if let Some(complete) = &config.complete {
                    let found = (config.matches)(&edit.value);
                    let highlighted = found.get(index).map(String::as_str);
                    if let Some(query) = complete(highlighted, &found) {
                        edit = start_edit(&query);
                        index = 0;
                    }
                }
            } else {
                let next = apply_edit(&edit, &key);
                if next != edit {
                    edit = next;
                    index = 0;
                } else if key == Key::Up || key == Key::Down {
                    let count = (config.matches)(&edit.value).len();
                    if count > 0 {
                        let delta = if key == Key::Up { -1i64 } else { 1 };
                        index = ((index as i64 + delta).rem_euclid(count as i64)) as usize;
                    }
                } else {
                    continue;
                }
            }
            drawn = render(self, &edit, index)?;
        }
    }
}

// --------------------------------------------------------------- select

/// Options for `select`.
#[derive(Default)]
pub struct SelectOptions {
    /// Choice selected before the first key.
    pub initial: Option<String>,
    /// Choices shown but skipped by navigation.
    pub disabled: Vec<String>,
    /// Maximum choices drawn at once. Defaults to all of them.
    pub limit: Option<usize>,
    /// Wrap around at the ends. Defaults to true.
    pub loop_: Option<bool>,
}

impl SelectOptions {
    pub fn new() -> Self {
        SelectOptions::default()
    }
    pub fn initial(mut self, value: impl Into<String>) -> Self {
        self.initial = Some(value.into());
        self
    }
    pub fn disabled(mut self, disabled: Vec<String>) -> Self {
        self.disabled = disabled;
        self
    }
    pub fn limit(mut self, limit: usize) -> Self {
        self.limit = Some(limit);
        self
    }
    pub fn loop_(mut self, loop_: bool) -> Self {
        self.loop_ = Some(loop_);
        self
    }
}

impl<'a> PromptSession<'a> {
    /// Present choices and return the selected one.
    ///
    /// On a terminal the list is navigable with the arrow keys (or `j`/`k`)
    /// and Enter; over a pipe it falls back to numbered input.
    pub fn select(
        &mut self,
        message: &str,
        choices: &[&str],
        options: &SelectOptions,
    ) -> PromptResult<String> {
        if choices.is_empty() {
            return Err(PromptError::invalid("select requires at least one choice"));
        }
        let disabled: HashSet<&str> = options.disabled.iter().map(String::as_str).collect();
        let enabled = |at: usize| choices.get(at).is_some_and(|c| !disabled.contains(c));
        let limit = options.limit.unwrap_or(choices.len());
        let loop_ = options.loop_.unwrap_or(true);
        let mut index = edge_index(choices.len(), &enabled, false);

        if let Some(initial) = &options.initial {
            match choices.iter().position(|c| *c == initial.as_str()) {
                Some(at) => index = at,
                None => {
                    return Err(PromptError::invalid(format!(
                        "select initial \"{initial}\" is not a choice"
                    )));
                }
            }
            if disabled.contains(initial.as_str()) {
                return Err(PromptError::invalid(format!(
                    "select initial \"{initial}\" is disabled"
                )));
            }
        }
        if limit < 1 {
            return Err(PromptError::invalid(format!(
                "select limit must be a positive integer, received {limit}"
            )));
        }

        if !self.interactive {
            return self.select_numbered(message, choices, &disabled);
        }

        let mut drawn = self.draw_choices(
            message,
            &owned(choices),
            index,
            limit,
            &|choice, _at| {
                if disabled.contains(choice) {
                    format!("{choice} (disabled)")
                } else {
                    choice.to_string()
                }
            },
            &[],
        )?;
        self.enable_raw();
        loop {
            let key = match self.next_key() {
                Ok(Some(key)) => key,
                Ok(None) => {
                    self.disable_raw();
                    return Err(self.cancel_list(drawn, message)?);
                }
                Err(error) => {
                    self.disable_raw();
                    return Err(error);
                }
            };
            if is_cancel_key(&key) || key == Key::Char('q') {
                self.disable_raw();
                return Err(self.cancel_list(drawn, message)?);
            }
            if key == Key::Enter {
                let choice = choices.get(index).copied();
                match choice {
                    Some(choice) if !disabled.contains(choice) => {
                        self.disable_raw();
                        self.finish_list(drawn, &format!("{message} {choice}"))?;
                        return Ok(choice.to_string());
                    }
                    _ => continue,
                }
            }
            let Some(moved) = navigate_index(&key, index, choices.len(), limit, &enabled, loop_)
            else {
                continue;
            };
            index = moved;
            drawn = self.draw_choices(
                message,
                &owned(choices),
                index,
                limit,
                &|choice, _at| {
                    if disabled.contains(choice) {
                        format!("{choice} (disabled)")
                    } else {
                        choice.to_string()
                    }
                },
                &[],
            )?;
        }
    }

    fn select_numbered(
        &mut self,
        message: &str,
        choices: &[&str],
        disabled: &HashSet<&str>,
    ) -> PromptResult<String> {
        loop {
            let rows: Vec<String> = choices
                .iter()
                .enumerate()
                .map(|(i, choice)| {
                    if disabled.contains(choice) {
                        format!("  {}) {} (disabled)", i + 1, choice)
                    } else {
                        format!("  {}) {}", i + 1, choice)
                    }
                })
                .collect();
            self.write_out(&format!("{message}\n{}\n", rows.join("\n")))?;
            let answer = self.question("Choice: ")?.trim().to_string();
            let parsed: Option<usize> =
                if !answer.is_empty() && answer.chars().all(|c| c.is_ascii_digit()) {
                    answer.parse::<usize>().ok()
                } else {
                    None
                };
            match parsed {
                Some(n) if n >= 1 && n <= choices.len() => {
                    let choice = choices[n - 1];
                    if disabled.contains(choice) {
                        self.write_out(&format!("Choice {answer} is disabled.\n"))?;
                        continue;
                    }
                    return Ok(choice.to_string());
                }
                _ => {
                    self.write_out(&format!("Choose a number from 1 to {}.\n", choices.len()))?;
                }
            }
        }
    }
}

pub(super) fn owned(choices: &[&str]) -> Vec<String> {
    choices.iter().map(|c| c.to_string()).collect()
}

// --------------------------------------------------------------- checkbox

/// Options for `checkbox`.
#[derive(Default)]
pub struct CheckboxOptions {
    /// 1-based indices checked when the answer is empty.
    pub defaults: Vec<usize>,
    /// Minimum number of selections.
    pub min: Option<usize>,
    /// Maximum number of selections.
    pub max: Option<usize>,
    /// Return an error message to reject the selection and ask again.
    pub validate: Option<Arc<dyn Fn(&[String]) -> Option<String> + Send + Sync>>,
    /// Choices shown but impossible to select.
    pub disabled: Vec<String>,
    /// Maximum choices drawn at once. Defaults to all of them.
    pub limit: Option<usize>,
}

impl CheckboxOptions {
    pub fn new() -> Self {
        CheckboxOptions::default()
    }
    pub fn defaults(mut self, defaults: Vec<usize>) -> Self {
        self.defaults = defaults;
        self
    }
    pub fn min(mut self, min: usize) -> Self {
        self.min = Some(min);
        self
    }
    pub fn max(mut self, max: usize) -> Self {
        self.max = Some(max);
        self
    }
    pub fn disabled(mut self, disabled: Vec<String>) -> Self {
        self.disabled = disabled;
        self
    }
    pub fn limit(mut self, limit: usize) -> Self {
        self.limit = Some(limit);
        self
    }
    pub fn validate<F>(mut self, validate: F) -> Self
    where
        F: Fn(&[String]) -> Option<String> + Send + Sync + 'static,
    {
        self.validate = Some(Arc::new(validate));
        self
    }
}

/// Parse `1 3` / `1,3` into sorted, de-duplicated 0-based indices.
fn parse_selection(answer: &str, count: usize) -> Option<Vec<usize>> {
    let mut picked: Vec<usize> = Vec::new();
    for token in answer.split(|c: char| c.is_whitespace() || c == ',') {
        if token.is_empty() {
            continue;
        }
        if !token.chars().all(|c| c.is_ascii_digit()) {
            return None;
        }
        let n: usize = token.parse().ok()?;
        if n < 1 || n > count {
            return None;
        }
        if !picked.contains(&(n - 1)) {
            picked.push(n - 1);
        }
    }
    picked.sort_unstable();
    Some(picked)
}

impl<'a> PromptSession<'a> {
    /// Present choices as checkboxes and return every selected choice.
    ///
    /// On a terminal: arrows (or `j`/`k`) move, Space toggles, `a` toggles
    /// all, Enter confirms. Over a pipe: numbers separated by spaces or
    /// commas (`1 3`); an empty answer uses `defaults`. The result follows
    /// the choice order.
    pub fn checkbox(
        &mut self,
        message: &str,
        choices: &[&str],
        options: &CheckboxOptions,
    ) -> PromptResult<Vec<String>> {
        if choices.is_empty() {
            return Err(PromptError::invalid(
                "checkbox requires at least one choice",
            ));
        }
        for index in &options.defaults {
            if *index < 1 || *index > choices.len() {
                return Err(PromptError::invalid(format!(
                    "checkbox default {index} is outside 1..{}",
                    choices.len()
                )));
            }
        }
        let disabled: HashSet<&str> = options.disabled.iter().map(String::as_str).collect();
        for index in &options.defaults {
            if disabled.contains(choices[index - 1]) {
                return Err(PromptError::invalid(format!(
                    "checkbox default {index} is disabled"
                )));
            }
        }
        let limit = options.limit.unwrap_or(choices.len());
        if limit < 1 {
            return Err(PromptError::invalid(format!(
                "checkbox limit must be a positive integer, received {limit}"
            )));
        }

        if !self.interactive {
            return self.checkbox_numbered(message, choices, options, &disabled);
        }

        let enabled = |at: usize| choices.get(at).is_some_and(|c| !disabled.contains(c));
        let mut selected: HashSet<usize> = options.defaults.iter().map(|index| index - 1).collect();
        let mut index = edge_index(choices.len(), &enabled, false);
        let mut problem: Option<String> = None;

        let render = |session: &mut PromptSession<'a>,
                      index: usize,
                      selected: &HashSet<usize>,
                      problem: &Option<String>|
         -> PromptResult<usize> {
            let extra: Vec<String> = problem.iter().cloned().collect();
            session.draw_choices(
                message,
                &owned(choices),
                index,
                limit,
                &|choice, at| {
                    let mark = if selected.contains(&at) { "[x]" } else { "[ ]" };
                    if disabled.contains(choice) {
                        format!("{mark} {choice} (disabled)")
                    } else {
                        format!("{mark} {choice}")
                    }
                },
                &extra,
            )
        };

        let mut drawn = render(self, index, &selected, &problem)?;
        self.enable_raw();
        loop {
            let key = match self.next_key() {
                Ok(Some(key)) => key,
                Ok(None) => {
                    self.disable_raw();
                    return Err(self.cancel_list(drawn, message)?);
                }
                Err(error) => {
                    self.disable_raw();
                    return Err(error);
                }
            };
            if is_cancel_key(&key) || key == Key::Char('q') {
                self.disable_raw();
                return Err(self.cancel_list(drawn, message)?);
            }
            if key == Key::Space {
                if enabled(index) && !selected.remove(&index) {
                    selected.insert(index);
                }
                problem = None;
            } else if key == Key::Char('a') {
                if choices
                    .iter()
                    .enumerate()
                    .all(|(at, _)| !enabled(at) || selected.contains(&at))
                {
                    selected.retain(|at| !enabled(*at));
                } else {
                    for at in 0..choices.len() {
                        if enabled(at) {
                            selected.insert(at);
                        }
                    }
                }
                problem = None;
            } else if key == Key::Enter {
                let values: Vec<String> = choices
                    .iter()
                    .enumerate()
                    .filter(|(at, _)| selected.contains(at))
                    .map(|(_, c)| c.to_string())
                    .collect();
                if let Some(min) = options.min {
                    if values.len() < min {
                        problem = Some(format!("Choose at least {min}."));
                    }
                }
                if problem.is_none() {
                    if let Some(max) = options.max {
                        if values.len() > max {
                            problem = Some(format!("Choose at most {max}."));
                        }
                    }
                }
                if problem.is_none() {
                    let rejected = options
                        .validate
                        .as_ref()
                        .and_then(|validate| validate(&values));
                    match rejected {
                        None => {
                            self.disable_raw();
                            let summary = format!("{message} {}", values.join(", "));
                            self.finish_list(drawn, summary.trim_end())?;
                            return Ok(values);
                        }
                        Some(rejected) => problem = Some(rejected),
                    }
                }
            } else {
                let Some(moved) = navigate_index(&key, index, choices.len(), limit, &enabled, true)
                else {
                    continue;
                };
                index = moved;
            }
            drawn = render(self, index, &selected, &problem)?;
        }
    }

    fn checkbox_numbered(
        &mut self,
        message: &str,
        choices: &[&str],
        options: &CheckboxOptions,
        disabled: &HashSet<&str>,
    ) -> PromptResult<Vec<String>> {
        loop {
            let rows: Vec<String> = choices
                .iter()
                .enumerate()
                .map(|(i, choice)| {
                    let mark = if options.defaults.contains(&(i + 1)) {
                        "[x]"
                    } else {
                        "[ ]"
                    };
                    if disabled.contains(choice) {
                        format!("  {mark} {}) {} (disabled)", i + 1, choice)
                    } else {
                        format!("  {mark} {}) {}", i + 1, choice)
                    }
                })
                .collect();
            self.write_out(&format!("{message}\n{}\n", rows.join("\n")))?;

            let answer = self.question("Selection: ")?.trim().to_string();
            let indices = if answer.is_empty() {
                let mut defaults: Vec<usize> = options.defaults.iter().map(|i| i - 1).collect();
                defaults.sort_unstable();
                defaults.dedup();
                Some(defaults)
            } else {
                parse_selection(&answer, choices.len())
            };

            let Some(indices) = indices else {
                self.write_out(&format!(
                    "Choose numbers from 1 to {}, separated by spaces or commas.\n",
                    choices.len()
                ))?;
                continue;
            };
            if indices.iter().any(|&i| disabled.contains(choices[i])) {
                self.write_out("Choose only enabled numbers.\n")?;
                continue;
            }
            if let Some(min) = options.min {
                if indices.len() < min {
                    self.write_out(&format!("Choose at least {min}.\n"))?;
                    continue;
                }
            }
            if let Some(max) = options.max {
                if indices.len() > max {
                    self.write_out(&format!("Choose at most {max}.\n"))?;
                    continue;
                }
            }
            let values: Vec<String> = indices.iter().map(|&i| choices[i].to_string()).collect();
            let problem = options
                .validate
                .as_ref()
                .and_then(|validate| validate(&values));
            match problem {
                None => return Ok(values),
                Some(problem) => self.write_out(&format!("{problem}\n"))?,
            }
        }
    }
}
