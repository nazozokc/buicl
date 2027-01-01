//! Filterable `search` and `autocomplete` prompts and their match scoring.

use std::sync::Arc;

use super::list::{owned, FilterListConfig};
use super::text::TextOptions;
use super::{PromptError, PromptResult, PromptSession};
// --------------------------------------------------------------- search / autocomplete

/// Options for `search`.
#[derive(Default)]
pub struct SearchOptions {
    /// Compare case-sensitively. Defaults to false.
    pub case_sensitive: Option<bool>,
    /// Maximum matches drawn at once. Defaults to 8.
    pub limit: Option<usize>,
}

impl SearchOptions {
    pub fn new() -> Self {
        SearchOptions::default()
    }
    pub fn case_sensitive(mut self, value: bool) -> Self {
        self.case_sensitive = Some(value);
        self
    }
    pub fn limit(mut self, limit: usize) -> Self {
        self.limit = Some(limit);
        self
    }
}

/// How typed text matches a choice in `autocomplete`.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum MatchKind {
    #[default]
    Prefix,
    Substring,
}

/// Options for `autocomplete`.
#[derive(Default)]
pub struct AutocompleteOptions {
    /// Accept free text when nothing matches. Defaults to false.
    pub allow_custom: Option<bool>,
    /// Compare case-sensitively. Defaults to false.
    pub case_sensitive: Option<bool>,
    /// Maximum suggestions drawn at once. Defaults to 8.
    pub limit: Option<usize>,
    /// How typed text matches a choice. Defaults to prefix.
    pub match_kind: Option<MatchKind>,
}

impl AutocompleteOptions {
    pub fn new() -> Self {
        AutocompleteOptions::default()
    }
    pub fn allow_custom(mut self, value: bool) -> Self {
        self.allow_custom = Some(value);
        self
    }
    pub fn case_sensitive(mut self, value: bool) -> Self {
        self.case_sensitive = Some(value);
        self
    }
    pub fn limit(mut self, limit: usize) -> Self {
        self.limit = Some(limit);
        self
    }
    pub fn match_kind(mut self, kind: MatchKind) -> Self {
        self.match_kind = Some(kind);
        self
    }
}

fn normalize(value: &str, case_sensitive: bool) -> String {
    if case_sensitive {
        value.to_string()
    } else {
        value.to_lowercase()
    }
}

fn matches_one(choice: &str, query: &str, case_sensitive: bool, kind: MatchKind) -> bool {
    let target = normalize(choice, case_sensitive);
    let needle = normalize(query, case_sensitive);
    match kind {
        MatchKind::Substring => target.contains(&needle),
        MatchKind::Prefix => target.starts_with(&needle),
    }
}

impl<'a> PromptSession<'a> {
    /// Filter `choices` by substring and return the selected one.
    ///
    /// On a terminal, typing narrows the list, arrows move and Enter
    /// selects. Over a pipe, answer with a number or a substring that
    /// matches exactly one choice.
    pub fn search(
        &mut self,
        message: &str,
        choices: &[&str],
        options: &SearchOptions,
    ) -> PromptResult<String> {
        if choices.is_empty() {
            return Err(PromptError::invalid("search requires at least one choice"));
        }
        let case_sensitive = options.case_sensitive.unwrap_or(false);
        let matches_of = |query: &str| -> Vec<String> {
            let needle = normalize(query, case_sensitive);
            choices
                .iter()
                .filter(|c| normalize(c, case_sensitive).contains(&needle))
                .map(|c| c.to_string())
                .collect()
        };
        let owned_choices = owned(choices);

        if !self.interactive {
            loop {
                let rows: Vec<String> = choices
                    .iter()
                    .enumerate()
                    .map(|(i, choice)| format!("  {}) {}", i + 1, choice))
                    .collect();
                self.write_out(&format!("{message}\n{}\n", rows.join("\n")))?;
                let answer = self.question("Search: ")?.trim().to_string();
                if !answer.is_empty() && answer.chars().all(|c| c.is_ascii_digit()) {
                    if let Ok(n) = answer.parse::<usize>() {
                        if n >= 1 && n <= choices.len() {
                            return Ok(choices[n - 1].to_string());
                        }
                    }
                    self.write_out(&format!("Choose a number from 1 to {}.\n", choices.len()))?;
                    continue;
                }
                let found = matches_of(&answer);
                if found.len() == 1 {
                    return Ok(found[0].clone());
                }
                if found.is_empty() {
                    self.write_out(&format!("No match for \"{answer}\".\n"))?;
                } else {
                    self.write_out(&format!(
                        "Matches {}. Be more specific.\n",
                        found.join(", ")
                    ))?;
                }
            }
        }

        let limit = options.limit.unwrap_or(8);
        if limit < 1 {
            return Err(PromptError::invalid(format!(
                "search limit must be a positive integer, received {limit}"
            )));
        }
        self.filter_list(&FilterListConfig {
            message: message.to_string(),
            limit,
            matches: Arc::new(move |query: &str| {
                let needle = normalize(query, case_sensitive);
                owned_choices
                    .iter()
                    .filter(|c| normalize(c, case_sensitive).contains(&needle))
                    .cloned()
                    .collect()
            }),
            empty_hint: Some(Arc::new(|_query| Some("  no match".to_string()))),
            accept: Arc::new(|_query, choice| choice.map(ToString::to_string)),
            complete: None,
        })
    }

    /// Ask for text with suggestions from `choices`.
    ///
    /// On a terminal, typing filters the list; arrows move, Tab completes
    /// and Enter accepts. Over a pipe, the line is matched by prefix (or
    /// substring).
    pub fn autocomplete(
        &mut self,
        message: &str,
        choices: &[&str],
        options: &AutocompleteOptions,
    ) -> PromptResult<String> {
        let allow_custom = options.allow_custom.unwrap_or(false);
        let case_sensitive = options.case_sensitive.unwrap_or(false);
        let match_kind = options.match_kind.unwrap_or_default();
        let owned_choices = owned(choices);

        if !self.interactive {
            let joined = choices.join(", ");
            let validate = {
                let choices_owned: Vec<String> = owned(choices);
                let joined_for_validate = joined.clone();
                move |answer: &str| -> Option<String> {
                    if allow_custom
                        || choices_owned
                            .iter()
                            .any(|c| matches_one(c, answer, case_sensitive, match_kind))
                    {
                        None
                    } else {
                        Some(format!("Choose one of: {joined_for_validate}"))
                    }
                }
            };
            let text_options = TextOptions::default().validate(validate);
            let value = self.text(&format!("{message} ({joined})"), &text_options)?;
            // An exact answer wins over a longer choice that merely matches it.
            if let Some(exact) = choices
                .iter()
                .find(|c| normalize(c, case_sensitive) == normalize(&value, case_sensitive))
            {
                return Ok(exact.to_string());
            }
            if let Some(first) = choices
                .iter()
                .find(|c| matches_one(c, &value, case_sensitive, match_kind))
            {
                return Ok(first.to_string());
            }
            return Ok(value);
        }

        let limit = options.limit.unwrap_or(8);
        if limit < 1 {
            return Err(PromptError::invalid(format!(
                "autocomplete limit must be a positive integer, received {limit}"
            )));
        }
        self.filter_list(&FilterListConfig {
            message: message.to_string(),
            limit,
            matches: Arc::new(move |query: &str| {
                owned_choices
                    .iter()
                    .filter(|c| matches_one(c, query, case_sensitive, match_kind))
                    .cloned()
                    .collect()
            }),
            empty_hint: Some(Arc::new(|query| {
                if query.is_empty() {
                    None
                } else {
                    Some("  no match".to_string())
                }
            })),
            accept: Arc::new(move |query, choice| {
                choice.map(ToString::to_string).or_else(|| {
                    if allow_custom {
                        Some(query.to_string())
                    } else {
                        None
                    }
                })
            }),
            complete: Some(Arc::new(|choice, found| {
                choice
                    .map(ToString::to_string)
                    .or_else(|| found.first().cloned())
            })),
        })
    }
}
