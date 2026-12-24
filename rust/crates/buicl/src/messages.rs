//! User-facing message catalog.
//!
//! Every string the toolkit prints because of a declaration lives here, so a
//! CLI can be translated without forking the renderers. Definition-time
//! validation errors are aimed at the developer and stay in English.
//!
//! A catalog is a plain struct of strings and template functions; `define_cli`
//! merges a [`PartialMessages`] over the English default.

use std::sync::Arc;

use crate::util::js_format_number;

type Template1 = Arc<dyn Fn(&str) -> String + Send + Sync>;
type TemplateChoice = Arc<dyn Fn(&str, &[String], &str) -> String + Send + Sync>;
type TemplateOpt = Arc<dyn Fn(&str, Option<&str>) -> String + Send + Sync>;
type TemplateNum = Arc<dyn Fn(&str, f64) -> String + Send + Sync>;
type TemplateNumStr = Arc<dyn Fn(&str, &str) -> String + Send + Sync>;
type TemplatePattern = Arc<dyn Fn(&str, &str, &str) -> String + Send + Sync>;
type TemplateEnv = Arc<dyn Fn(&str, &str, &str) -> String + Send + Sync>;

/// Everything the toolkit can say to an end user.
#[derive(Clone)]
pub struct Messages {
    /// Help section titles.
    pub usage: String,
    pub commands: String,
    pub arguments: String,
    pub options: String,
    pub inherited_options: String,
    pub examples: String,
    /// Description of the implicit `help` command.
    pub help_command: String,
    pub help_hint: Template1,
    pub usage_hint: Template1,
    pub unknown_option: TemplateOpt,
    pub unknown_command: TemplateOpt,
    pub missing_option: Template1,
    pub missing_argument: Template1,
    pub option_needs_value: Template1,
    pub option_takes_no_value: Template1,
    pub option_does_not_apply: Arc<dyn Fn(&str, &str) -> String + Send + Sync>,
    pub option_does_not_apply_hint: Template1,
    pub invalid_choice: TemplateChoice,
    pub invalid_number: TemplateNumStr,
    pub below_min: TemplateNum,
    pub above_max: TemplateNum,
    pub too_short: TemplateNum,
    pub too_long: TemplateNum,
    pub pattern_mismatch: TemplatePattern,
    pub custom_invalid: Arc<dyn Fn(&str, &str) -> String + Send + Sync>,
    pub env_invalid: TemplateEnv,
    pub deprecated_option: TemplateOpt,
    pub deprecated_command: TemplateOpt,
}

impl Messages {
    /// The English catalog.
    pub fn english() -> Self {
        default_messages()
    }

    /// The Japanese catalog, ready to pass as `messages`.
    pub fn japanese() -> Self {
        ja_messages()
    }

    /// Merge a partial catalog over this one.
    pub fn merged(&self, partial: &PartialMessages) -> Self {
        let mut next = self.clone();
        partial.apply(&mut next);
        next
    }

    pub fn help_hint_text(&self, cli: &str) -> String {
        (self.help_hint)(cli)
    }

    pub fn usage_hint_text(&self, cli: &str) -> String {
        (self.usage_hint)(cli)
    }

    pub fn unknown_option_text(&self, option: &str, suggestion: Option<&str>) -> String {
        (self.unknown_option)(option, suggestion)
    }

    pub fn unknown_command_text(&self, command: &str, suggestion: Option<&str>) -> String {
        (self.unknown_command)(command, suggestion)
    }

    pub fn invalid_choice_text(&self, subject: &str, choices: &[String], value: &str) -> String {
        (self.invalid_choice)(subject, choices, value)
    }
}

fn reason_suffix(reason: Option<&str>) -> String {
    match reason {
        None => String::new(),
        Some(r) => format!(": {r}"),
    }
}

/// The English catalog, used when a CLI declares none.
pub fn default_messages() -> Messages {
    Messages {
        usage: "USAGE".to_string(),
        commands: "COMMANDS".to_string(),
        arguments: "ARGUMENTS".to_string(),
        options: "OPTIONS".to_string(),
        inherited_options: "INHERITED OPTIONS".to_string(),
        examples: "EXAMPLES".to_string(),
        help_command: "show help for a command".to_string(),
        help_hint: Arc::new(|cli| format!("Run `{cli} help <command>` for a command's options.")),
        usage_hint: Arc::new(|cli| format!("Run `{cli} help` for usage.")),
        unknown_option: Arc::new(|option, suggestion| match suggestion {
            None => format!("unknown option '{option}'"),
            Some(s) => format!("unknown option '{option}' — did you mean '{s}'?"),
        }),
        unknown_command: Arc::new(|command, suggestion| match suggestion {
            None => format!("unknown command '{command}'"),
            Some(s) => format!("unknown command '{command}' — did you mean '{s}'?"),
        }),
        missing_option: Arc::new(|label| format!("option '{label}' is required")),
        missing_argument: Arc::new(|label| format!("missing required argument '{label}'")),
        option_needs_value: Arc::new(|option| format!("option '{option}' needs a value")),
        option_takes_no_value: Arc::new(|option| format!("'{option}' does not take a value")),
        option_does_not_apply: Arc::new(|option, command| {
            format!("option '{option}' does not apply to command '{command}'")
        }),
        option_does_not_apply_hint: Arc::new(|command| {
            format!("Declare it on '{command}', or move it to the CLI-wide options.")
        }),
        invalid_choice: Arc::new(|subject, choices, value| {
            format!(
                "{subject} must be one of {} (got '{value}')",
                choices.join(", ")
            )
        }),
        invalid_number: Arc::new(|subject, value| {
            format!("{subject} expects a number, got '{value}'")
        }),
        below_min: Arc::new(|subject, min| {
            format!("{subject} must be at least {}", js_format_number(min))
        }),
        above_max: Arc::new(|subject, max| {
            format!("{subject} must be at most {}", js_format_number(max))
        }),
        too_short: Arc::new(|subject, min| {
            format!(
                "{subject} must be at least {} characters",
                js_format_number(min)
            )
        }),
        too_long: Arc::new(|subject, max| {
            format!(
                "{subject} must be at most {} characters",
                js_format_number(max)
            )
        }),
        pattern_mismatch: Arc::new(|subject, pattern, value| {
            format!("{subject} does not match {pattern} (got '{value}')")
        }),
        custom_invalid: Arc::new(|subject, detail| format!("{subject} is invalid: {detail}")),
        env_invalid: Arc::new(|name, option, detail| {
            format!("environment variable '{name}' for '{option}' is invalid: {detail}")
        }),
        deprecated_option: Arc::new(|option, reason| {
            format!("option '{option}' is deprecated{}", reason_suffix(reason))
        }),
        deprecated_command: Arc::new(|command, reason| {
            format!("command '{command}' is deprecated{}", reason_suffix(reason))
        }),
    }
}

/// Japanese catalog, ready to pass as `messages`.
pub fn ja_messages() -> Messages {
    Messages {
        usage: "使い方".to_string(),
        commands: "コマンド".to_string(),
        arguments: "引数".to_string(),
        options: "オプション".to_string(),
        inherited_options: "継承オプション".to_string(),
        examples: "例".to_string(),
        help_command: "コマンドのヘルプを表示".to_string(),
        help_hint: Arc::new(|cli| {
            format!("`{cli} help <command>` で各コマンドのオプションを表示します。")
        }),
        usage_hint: Arc::new(|cli| format!("`{cli} help` で使い方を表示します。")),
        unknown_option: Arc::new(|option, suggestion| match suggestion {
            None => format!("不明なオプション '{option}'"),
            Some(s) => format!("不明なオプション '{option}' — '{s}' のことですか？"),
        }),
        unknown_command: Arc::new(|command, suggestion| match suggestion {
            None => format!("不明なコマンド '{command}'"),
            Some(s) => format!("不明なコマンド '{command}' — '{s}' のことですか？"),
        }),
        missing_option: Arc::new(|label| format!("オプション '{label}' は必須です")),
        missing_argument: Arc::new(|label| format!("必須の引数 '{label}' がありません")),
        option_needs_value: Arc::new(|option| format!("オプション '{option}' には値が必要です")),
        option_takes_no_value: Arc::new(|option| format!("'{option}' は値を受け取りません")),
        option_does_not_apply: Arc::new(|option, command| {
            format!("オプション '{option}' はコマンド '{command}' には適用できません")
        }),
        option_does_not_apply_hint: Arc::new(|command| {
            format!("'{command}' で宣言するか、CLI 全体のオプションに移動してください。")
        }),
        invalid_choice: Arc::new(|subject, choices, value| {
            format!(
                "{subject} は {} のいずれかである必要があります（'{value}' が指定されました）",
                choices.join(", ")
            )
        }),
        invalid_number: Arc::new(|subject, value| {
            format!("{subject} には数値が必要です（'{value}' が指定されました）")
        }),
        below_min: Arc::new(|subject, min| {
            format!(
                "{subject} は {} 以上である必要があります",
                js_format_number(min)
            )
        }),
        above_max: Arc::new(|subject, max| {
            format!(
                "{subject} は {} 以下である必要があります",
                js_format_number(max)
            )
        }),
        too_short: Arc::new(|subject, min| {
            format!(
                "{subject} は {} 文字以上である必要があります",
                js_format_number(min)
            )
        }),
        too_long: Arc::new(|subject, max| {
            format!(
                "{subject} は {} 文字以下である必要があります",
                js_format_number(max)
            )
        }),
        pattern_mismatch: Arc::new(|subject, pattern, value| {
            format!("{subject} は {pattern} に一致しません（'{value}' が指定されました）")
        }),
        custom_invalid: Arc::new(|subject, detail| format!("{subject} が不正です: {detail}")),
        env_invalid: Arc::new(|name, option, detail| {
            format!("環境変数 '{name}'（'{option}'）が不正です: {detail}")
        }),
        deprecated_option: Arc::new(|option, reason| {
            format!(
                "オプション '{option}' は非推奨です{}",
                reason_suffix(reason)
            )
        }),
        deprecated_command: Arc::new(|command, reason| {
            format!("コマンド '{command}' は非推奨です{}", reason_suffix(reason))
        }),
    }
}

/// Overrides for the user-facing message catalog; merged over English.
#[derive(Clone, Default)]
pub struct PartialMessages {
    pub usage: Option<String>,
    pub commands: Option<String>,
    pub arguments: Option<String>,
    pub options: Option<String>,
    pub inherited_options: Option<String>,
    pub examples: Option<String>,
    pub help_command: Option<String>,
    pub help_hint: Option<Template1>,
    pub usage_hint: Option<Template1>,
    pub unknown_option: Option<TemplateOpt>,
    pub unknown_command: Option<TemplateOpt>,
    pub missing_option: Option<Template1>,
    pub missing_argument: Option<Template1>,
    pub option_needs_value: Option<Template1>,
    pub option_takes_no_value: Option<Template1>,
    pub option_does_not_apply: Option<Arc<dyn Fn(&str, &str) -> String + Send + Sync>>,
    pub option_does_not_apply_hint: Option<Template1>,
    pub invalid_choice: Option<TemplateChoice>,
    pub invalid_number: Option<TemplateNumStr>,
    pub below_min: Option<TemplateNum>,
    pub above_max: Option<TemplateNum>,
    pub too_short: Option<TemplateNum>,
    pub too_long: Option<TemplateNum>,
    pub pattern_mismatch: Option<TemplatePattern>,
    pub custom_invalid: Option<Arc<dyn Fn(&str, &str) -> String + Send + Sync>>,
    pub env_invalid: Option<TemplateEnv>,
    pub deprecated_option: Option<TemplateOpt>,
    pub deprecated_command: Option<TemplateOpt>,
}

impl PartialMessages {
    pub fn new() -> Self {
        Self::default()
    }

    fn apply(&self, target: &mut Messages) {
        macro_rules! take {
            ($field:ident) => {
                if let Some(v) = &self.$field {
                    target.$field = v.clone();
                }
            };
        }
        take!(usage);
        take!(commands);
        take!(arguments);
        take!(options);
        take!(inherited_options);
        take!(examples);
        take!(help_command);
        take!(help_hint);
        take!(usage_hint);
        take!(unknown_option);
        take!(unknown_command);
        take!(missing_option);
        take!(missing_argument);
        take!(option_needs_value);
        take!(option_takes_no_value);
        take!(option_does_not_apply);
        take!(option_does_not_apply_hint);
        take!(invalid_choice);
        take!(invalid_number);
        take!(below_min);
        take!(above_max);
        take!(too_short);
        take!(too_long);
        take!(pattern_mismatch);
        take!(custom_invalid);
        take!(env_invalid);
        take!(deprecated_option);
        take!(deprecated_command);
    }

    /// Everything overridden, for plugin merging.
    pub fn is_empty(&self) -> bool {
        self.usage.is_none()
            && self.commands.is_none()
            && self.arguments.is_none()
            && self.options.is_none()
            && self.inherited_options.is_none()
            && self.examples.is_none()
            && self.help_command.is_none()
            && self.help_hint.is_none()
            && self.usage_hint.is_none()
            && self.unknown_option.is_none()
            && self.unknown_command.is_none()
            && self.missing_option.is_none()
            && self.missing_argument.is_none()
            && self.option_needs_value.is_none()
            && self.option_takes_no_value.is_none()
            && self.option_does_not_apply.is_none()
            && self.option_does_not_apply_hint.is_none()
            && self.invalid_choice.is_none()
            && self.invalid_number.is_none()
            && self.below_min.is_none()
            && self.above_max.is_none()
            && self.too_short.is_none()
            && self.too_long.is_none()
            && self.pattern_mismatch.is_none()
            && self.custom_invalid.is_none()
            && self.env_invalid.is_none()
            && self.deprecated_option.is_none()
            && self.deprecated_command.is_none()
    }

    /// Overlay `other`'s overrides on top of these, key by key.
    pub fn overlaid_with(&self, other: &PartialMessages) -> PartialMessages {
        let mut out = self.clone();
        macro_rules! take {
            ($field:ident) => {
                if other.$field.is_some() {
                    out.$field = other.$field.clone();
                }
            };
        }
        take!(usage);
        take!(commands);
        take!(arguments);
        take!(options);
        take!(inherited_options);
        take!(examples);
        take!(help_command);
        take!(help_hint);
        take!(usage_hint);
        take!(unknown_option);
        take!(unknown_command);
        take!(missing_option);
        take!(missing_argument);
        take!(option_needs_value);
        take!(option_takes_no_value);
        take!(option_does_not_apply);
        take!(option_does_not_apply_hint);
        take!(invalid_choice);
        take!(invalid_number);
        take!(below_min);
        take!(above_max);
        take!(too_short);
        take!(too_long);
        take!(pattern_mismatch);
        take!(custom_invalid);
        take!(env_invalid);
        take!(deprecated_option);
        take!(deprecated_command);
        out
    }
}
