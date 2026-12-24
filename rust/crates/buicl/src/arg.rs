//! Argument specifications and builders.
//!
//! Each builder wraps an [`ArgSpec`] whose kind-specific fields are set by the
//! builder; a spec built by hand and one built with a builder are
//! interchangeable — serialisability is the point, not an accident. The one
//! deliberate exception is `custom`, which carries a `parse` function, exactly
//! as in the TypeScript API.
//!
//! Where TS narrows `values` at the type level, Rust reads them back through
//! the typed getters on [`Values`]: a missing optional argument is `None`, a
//! counter is always present, a repeated positional is always a list.

use std::any::Any;
use std::sync::Arc;

/// Discriminant of every argument specification.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ArgKind {
    String,
    Number,
    Boolean,
    Count,
    Positional,
    Custom,
}

/// Why an argument is deprecated: a bare flag, or a reason shown with it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Deprecated {
    Flag,
    Reason(String),
}

impl Deprecated {
    /// The reason, if one was given.
    pub fn reason(&self) -> Option<&str> {
        match self {
            Deprecated::Flag => None,
            Deprecated::Reason(reason) => Some(reason),
        }
    }
}

/// A value produced by parsing. Numbers are `f64` (JavaScript semantics);
/// custom parsers may store any `'static` payload via [`Value::custom`].
#[derive(Clone)]
pub enum Value {
    String(String),
    Number(f64),
    Bool(bool),
    Count(i64),
    List(Vec<Value>),
    Custom(Arc<dyn Any + Send + Sync>),
}

impl Value {
    pub fn string(value: impl Into<String>) -> Self {
        Value::String(value.into())
    }

    pub fn number(value: f64) -> Self {
        Value::Number(value)
    }

    pub fn bool_(value: bool) -> Self {
        Value::Bool(value)
    }

    pub fn count(value: i64) -> Self {
        Value::Count(value)
    }

    pub fn list(values: Vec<Value>) -> Self {
        Value::List(values)
    }

    /// Wrap an arbitrary payload for `arg::custom` results.
    pub fn custom<T: Any + Send + Sync>(value: T) -> Self {
        Value::Custom(Arc::new(value))
    }

    pub fn as_str(&self) -> Option<&str> {
        match self {
            Value::String(s) => Some(s),
            _ => None,
        }
    }

    pub fn as_f64(&self) -> Option<f64> {
        match self {
            Value::Number(n) => Some(*n),
            _ => None,
        }
    }

    pub fn as_bool(&self) -> Option<bool> {
        match self {
            Value::Bool(b) => Some(*b),
            _ => None,
        }
    }

    pub fn as_count(&self) -> Option<i64> {
        match self {
            Value::Count(n) => Some(*n),
            Value::Number(n) if n.fract() == 0.0 => Some(*n as i64),
            _ => None,
        }
    }

    pub fn as_list(&self) -> Option<&[Value]> {
        match self {
            Value::List(values) => Some(values),
            _ => None,
        }
    }

    /// The payload of a custom value, if it is a `T`.
    pub fn downcast_ref<T: Any>(&self) -> Option<&T> {
        match self {
            Value::Custom(payload) => payload.downcast_ref::<T>(),
            _ => None,
        }
    }
}

impl std::fmt::Debug for Value {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Value::String(s) => write!(f, "String({s:?})"),
            Value::Number(n) => write!(f, "Number({n:?})"),
            Value::Bool(b) => write!(f, "Bool({b:?})"),
            Value::Count(n) => write!(f, "Count({n:?})"),
            Value::List(values) => write!(f, "List({values:?})"),
            Value::Custom(_) => write!(f, "Custom(..)"),
        }
    }
}

impl PartialEq for Value {
    fn eq(&self, other: &Self) -> bool {
        match (self, other) {
            (Value::String(a), Value::String(b)) => a == b,
            (Value::Number(a), Value::Number(b)) => a == b,
            (Value::Bool(a), Value::Bool(b)) => a == b,
            (Value::Count(a), Value::Count(b)) => a == b,
            (Value::List(a), Value::List(b)) => a == b,
            _ => false,
        }
    }
}

/// The `values` table produced from an argument table, in declaration order.
#[derive(Debug, Clone, Default)]
pub struct Values {
    entries: Vec<(String, Value)>,
}

impl Values {
    pub fn new() -> Self {
        Values {
            entries: Vec::new(),
        }
    }

    /// Insert or replace a value, keeping first-insertion order.
    pub fn insert(&mut self, key: impl Into<String>, value: Value) {
        let key = key.into();
        if let Some(existing) = self.entries.iter_mut().find(|(k, _)| *k == key) {
            existing.1 = value;
        } else {
            self.entries.push((key, value));
        }
    }

    pub fn get(&self, key: &str) -> Option<&Value> {
        self.entries.iter().find(|(k, _)| k == key).map(|(_, v)| v)
    }

    pub fn get_mut(&mut self, key: &str) -> Option<&mut Value> {
        self.entries
            .iter_mut()
            .find(|(k, _)| k == key)
            .map(|(_, v)| v)
    }

    pub fn remove(&mut self, key: &str) -> Option<Value> {
        let pos = self.entries.iter().position(|(k, _)| k == key)?;
        Some(self.entries.remove(pos).1)
    }

    pub fn has(&self, key: &str) -> bool {
        self.entries.iter().any(|(k, _)| k == key)
    }

    pub fn len(&self) -> usize {
        self.entries.len()
    }

    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    pub fn iter(&self) -> impl Iterator<Item = (&str, &Value)> {
        self.entries.iter().map(|(k, v)| (k.as_str(), v))
    }

    pub fn keys(&self) -> impl Iterator<Item = &str> {
        self.entries.iter().map(|(k, _)| k.as_str())
    }

    pub fn get_str(&self, key: &str) -> Option<&str> {
        self.get(key).and_then(Value::as_str)
    }

    pub fn get_f64(&self, key: &str) -> Option<f64> {
        self.get(key).and_then(Value::as_f64)
    }

    pub fn get_bool(&self, key: &str) -> Option<bool> {
        self.get(key).and_then(Value::as_bool)
    }

    pub fn get_count(&self, key: &str) -> Option<i64> {
        self.get(key).and_then(Value::as_count)
    }

    pub fn get_list(&self, key: &str) -> Option<&[Value]> {
        self.get(key).and_then(Value::as_list)
    }

    /// A repeated string argument as owned strings.
    pub fn get_string_list(&self, key: &str) -> Option<Vec<String>> {
        self.get_list(key).map(|values| {
            values
                .iter()
                .filter_map(Value::as_str)
                .map(ToString::to_string)
                .collect()
        })
    }

    /// A custom payload of type `T`.
    pub fn get_custom<T: Any>(&self, key: &str) -> Option<&T> {
        self.get(key).and_then(Value::downcast_ref::<T>)
    }
}

impl IntoIterator for Values {
    type Item = (String, Value);
    type IntoIter = std::vec::IntoIter<(String, Value)>;

    fn into_iter(self) -> Self::IntoIter {
        self.entries.into_iter()
    }
}

/// One argument specification: plain data, with `parse` (custom) and
/// `validator` (string pattern predicate) as the deliberate exceptions.
#[derive(Clone)]
pub struct ArgSpec {
    pub kind: ArgKind,
    pub description: Option<String>,
    /// Keep the argument out of help listings; it still parses.
    pub hidden: bool,
    /// Warn on use. A reason is shown with the warning.
    pub deprecated: Option<Deprecated>,
    pub short: Option<char>,
    pub multiple: bool,
    pub required: Option<bool>,
    pub default: Option<Value>,
    /// Environment variable fallback(s), applied after the CLI and before the default.
    pub env: Vec<String>,
    // String / positional validation.
    pub choices: Option<Vec<String>>,
    /// Minimum string length in UTF-16 code units (JS `String.length`).
    pub min_len: Option<usize>,
    /// Maximum string length in UTF-16 code units.
    pub max_len: Option<usize>,
    /// Label shown in pattern-mismatch messages, e.g. `/^a+$/`.
    pub pattern_label: Option<String>,
    /// Pattern predicate replacing TS's `RegExp` (zero-dependency constraint).
    pub validator: Option<Arc<dyn Fn(&str) -> bool + Send + Sync>>,
    // Number validation.
    pub min: Option<f64>,
    pub max: Option<f64>,
    // Boolean.
    /// `negatable` defaults to true for booleans.
    pub negatable: bool,
    // Custom.
    /// Placeholder shown in help, e.g. `url`.
    pub placeholder: Option<String>,
    pub parse: Option<Arc<dyn Fn(&str) -> Result<Value, String> + Send + Sync>>,
}

impl std::fmt::Debug for ArgSpec {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ArgSpec")
            .field("kind", &self.kind)
            .field("short", &self.short)
            .field("multiple", &self.multiple)
            .field("required", &self.required)
            .field("default", &self.default)
            .finish_non_exhaustive()
    }
}

impl ArgSpec {
    fn base(kind: ArgKind) -> Self {
        ArgSpec {
            kind,
            description: None,
            hidden: false,
            deprecated: None,
            short: None,
            multiple: false,
            required: None,
            default: None,
            env: Vec::new(),
            choices: None,
            min_len: None,
            max_len: None,
            pattern_label: None,
            validator: None,
            min: None,
            max: None,
            // Only meaningful for booleans; defaults to true there.
            negatable: true,
            placeholder: None,
            parse: None,
        }
    }

    /// A hand-written spec, for declarations built as data.
    pub fn new(kind: ArgKind) -> Self {
        Self::base(kind)
    }

    pub fn is_positional(&self) -> bool {
        self.kind == ArgKind::Positional
    }

    pub fn is_boolean(&self) -> bool {
        self.kind == ArgKind::Boolean
    }
}

macro_rules! builder_common {
    ($name:ty) => {
        impl $name {
            /// Description shown in help.
            pub fn description(mut self, text: impl Into<String>) -> Self {
                self.0.description = Some(text.into());
                self
            }

            /// Keep the argument out of help listings; it still parses.
            pub fn hidden(mut self, hidden: bool) -> Self {
                self.0.hidden = hidden;
                self
            }

            /// Warn on use, without a reason.
            pub fn deprecated(mut self) -> Self {
                self.0.deprecated = Some(Deprecated::Flag);
                self
            }

            /// Warn on use, with a reason shown in the warning.
            pub fn deprecated_with_reason(mut self, reason: impl Into<String>) -> Self {
                self.0.deprecated = Some(Deprecated::Reason(reason.into()));
                self
            }
        }
    };
}

macro_rules! builder_option_common {
    ($name:ty) => {
        impl $name {
            /// Short flag spelling, e.g. `'v'` for `-v`.
            pub fn short(mut self, short: char) -> Self {
                self.0.short = Some(short);
                self
            }

            /// Environment variable fallback(s), tried in order.
            pub fn env(mut self, name: impl Into<String>) -> Self {
                self.0.env.push(name.into());
                self
            }

            /// Another environment variable fallback, tried after earlier ones.
            pub fn env_also(mut self, name: impl Into<String>) -> Self {
                self.0.env.push(name.into());
                self
            }
        }
    };
}

/// Builder for `arg::string`.
#[derive(Clone)]
pub struct StringBuilder(pub ArgSpec);
builder_common!(StringBuilder);
builder_option_common!(StringBuilder);
impl StringBuilder {
    pub fn multiple(mut self, multiple: bool) -> Self {
        self.0.multiple = multiple;
        self
    }
    pub fn required(mut self, required: bool) -> Self {
        self.0.required = Some(required);
        self
    }
    pub fn default(mut self, value: impl Into<String>) -> Self {
        self.0.default = Some(Value::String(value.into()));
        self
    }
    pub fn choices(mut self, choices: &[&str]) -> Self {
        self.0.choices = Some(choices.iter().map(|c| c.to_string()).collect());
        self
    }
    /// Minimum length in UTF-16 code units.
    pub fn min(mut self, min: usize) -> Self {
        self.0.min_len = Some(min);
        self
    }
    /// Maximum length in UTF-16 code units.
    pub fn max(mut self, max: usize) -> Self {
        self.0.max_len = Some(max);
        self
    }
    /// Validate against a predicate; `label` is shown in mismatch messages.
    /// Replaces the TS `pattern: RegExp` (there is no regex engine to depend on).
    pub fn pattern(
        mut self,
        label: impl Into<String>,
        validator: impl Fn(&str) -> bool + Send + Sync + 'static,
    ) -> Self {
        self.0.pattern_label = Some(label.into());
        self.0.validator = Some(Arc::new(validator));
        self
    }
}
impl From<StringBuilder> for ArgSpec {
    fn from(b: StringBuilder) -> Self {
        b.0
    }
}
impl From<ArgSpec> for StringBuilder {
    fn from(spec: ArgSpec) -> Self {
        StringBuilder(spec)
    }
}

/// Builder for `arg::number`.
#[derive(Clone)]
pub struct NumberBuilder(pub ArgSpec);
builder_common!(NumberBuilder);
builder_option_common!(NumberBuilder);
impl NumberBuilder {
    pub fn multiple(mut self, multiple: bool) -> Self {
        self.0.multiple = multiple;
        self
    }
    pub fn required(mut self, required: bool) -> Self {
        self.0.required = Some(required);
        self
    }
    pub fn default(mut self, value: f64) -> Self {
        self.0.default = Some(Value::Number(value));
        self
    }
    pub fn min(mut self, min: f64) -> Self {
        self.0.min = Some(min);
        self
    }
    pub fn max(mut self, max: f64) -> Self {
        self.0.max = Some(max);
        self
    }
}
impl From<NumberBuilder> for ArgSpec {
    fn from(b: NumberBuilder) -> Self {
        b.0
    }
}

/// Builder for `arg::boolean`.
#[derive(Clone)]
pub struct BooleanBuilder(pub ArgSpec);
builder_common!(BooleanBuilder);
builder_option_common!(BooleanBuilder);
impl BooleanBuilder {
    pub fn required(mut self, required: bool) -> Self {
        self.0.required = Some(required);
        self
    }
    pub fn default(mut self, value: bool) -> Self {
        self.0.default = Some(Value::Bool(value));
        self
    }
    /// Whether `--no-name` is accepted (default `true`).
    pub fn negatable(mut self, negatable: bool) -> Self {
        self.0.negatable = negatable;
        self
    }
}
impl From<BooleanBuilder> for ArgSpec {
    fn from(b: BooleanBuilder) -> Self {
        b.0
    }
}

/// Builder for `arg::count`.
#[derive(Clone)]
pub struct CountBuilder(pub ArgSpec);
builder_common!(CountBuilder);
builder_option_common!(CountBuilder);
impl CountBuilder {
    pub fn default(mut self, value: i64) -> Self {
        self.0.default = Some(Value::Count(value));
        self
    }
}
impl From<CountBuilder> for ArgSpec {
    fn from(b: CountBuilder) -> Self {
        b.0
    }
}

/// Builder for `arg::positional`.
#[derive(Clone)]
pub struct PositionalBuilder(pub ArgSpec);
builder_common!(PositionalBuilder);
impl PositionalBuilder {
    pub fn required(mut self, required: bool) -> Self {
        self.0.required = Some(required);
        self
    }
    pub fn multiple(mut self, multiple: bool) -> Self {
        self.0.multiple = multiple;
        self
    }
    pub fn default(mut self, value: impl Into<String>) -> Self {
        self.0.default = Some(Value::String(value.into()));
        self
    }
    pub fn choices(mut self, choices: &[&str]) -> Self {
        self.0.choices = Some(choices.iter().map(|c| c.to_string()).collect());
        self
    }
    pub fn min(mut self, min: usize) -> Self {
        self.0.min_len = Some(min);
        self
    }
    pub fn max(mut self, max: usize) -> Self {
        self.0.max_len = Some(max);
        self
    }
}
impl From<PositionalBuilder> for ArgSpec {
    fn from(b: PositionalBuilder) -> Self {
        b.0
    }
}

/// Builder for `arg::custom`.
#[derive(Clone)]
pub struct CustomBuilder(pub ArgSpec);
builder_common!(CustomBuilder);
builder_option_common!(CustomBuilder);
impl CustomBuilder {
    pub fn multiple(mut self, multiple: bool) -> Self {
        self.0.multiple = multiple;
        self
    }
    pub fn required(mut self, required: bool) -> Self {
        self.0.required = Some(required);
        self
    }
    pub fn default(mut self, value: Value) -> Self {
        self.0.default = Some(value);
        self
    }
    /// Placeholder shown in help, e.g. `url`.
    pub fn placeholder(mut self, placeholder: impl Into<String>) -> Self {
        self.0.placeholder = Some(placeholder.into());
        self
    }
}
impl From<CustomBuilder> for ArgSpec {
    fn from(b: CustomBuilder) -> Self {
        b.0
    }
}

/// Declare a string option: `--name <value>`.
pub fn string() -> StringBuilder {
    StringBuilder(ArgSpec::base(ArgKind::String))
}

/// Declare a number option: `--name <value>`, coerced and range-checked.
pub fn number() -> NumberBuilder {
    NumberBuilder(ArgSpec::base(ArgKind::Number))
}

/// Declare a boolean switch: `--name`. Pass `.negatable(false)` to reject `--no-name`.
pub fn boolean() -> BooleanBuilder {
    BooleanBuilder(ArgSpec::base(ArgKind::Boolean))
}

/// Declare a counting flag: `-v`, `-vv`, `--verbose --verbose`.
pub fn count() -> CountBuilder {
    CountBuilder(ArgSpec::base(ArgKind::Count))
}

/// Declare a positional argument.
///
/// A single positional is required unless `.required(false)`; a repeated one
/// is optional and always yields a list.
pub fn positional() -> PositionalBuilder {
    PositionalBuilder(ArgSpec::base(ArgKind::Positional))
}

/// Declare a string option restricted to a literal set.
pub fn one_of(choices: &[&str]) -> StringBuilder {
    let mut spec = ArgSpec::base(ArgKind::String);
    spec.choices = Some(choices.iter().map(|c| c.to_string()).collect());
    StringBuilder(spec)
}

/// `arg.enum` alias, matching the TS builder namespace.
pub fn enum_(choices: &[&str]) -> StringBuilder {
    one_of(choices)
}

/// Declare an option parsed by your own function.
///
/// The spec is no longer plain serialisable data: `parse` is a function.
/// Everything else (help, env fallback, repetition) still derives from it.
pub fn custom<F>(parse: F) -> CustomBuilder
where
    F: Fn(&str) -> Result<Value, String> + Send + Sync + 'static,
{
    let mut spec = ArgSpec::base(ArgKind::Custom);
    spec.parse = Some(Arc::new(parse));
    CustomBuilder(spec)
}

/// Like [`custom`], but the parser returns a typed payload `T`, stored as
/// [`Value::Custom`] and read back with `Values::get_custom::<T>()`.
pub fn custom_typed<T, F>(parse: F) -> CustomBuilder
where
    T: Any + Send + Sync + 'static,
    F: Fn(&str) -> Result<T, String> + Send + Sync + 'static,
{
    custom(move |raw| parse(raw).map(Value::custom))
}
