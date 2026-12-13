/**
 * User-facing message catalog.
 *
 * Every string the toolkit prints because of a declaration lives here, so a CLI
 * can be translated without forking the renderers. Definition-time validation
 * errors are aimed at the developer and stay in English.
 *
 * A catalog is a plain object of strings and template functions; `defineCli`
 * merges a partial catalog over the English default.
 */

/** Everything the toolkit can say to an end user. */
export interface Messages {
  /** Help section titles. */
  readonly usage: string;
  readonly commands: string;
  readonly arguments: string;
  readonly options: string;
  readonly inheritedOptions: string;
  readonly examples: string;
  /** Description of the implicit `help` command. */
  readonly helpCommand: string;
  /** Footer pointing at per-command help. */
  helpHint(cli: string): string;
  /** Hint printed under a usage error. */
  usageHint(cli: string): string;

  /** Errors. */
  unknownOption(option: string, suggestion?: string): string;
  unknownCommand(command: string, suggestion?: string): string;
  missingOption(label: string): string;
  /** `label` already includes the angle brackets, e.g. `<file>...`. */
  missingArgument(label: string): string;
  optionNeedsValue(option: string): string;
  optionTakesNoValue(option: string): string;
  optionDoesNotApply(option: string, command: string): string;
  optionDoesNotApplyHint(command: string): string;
  invalidChoice(subject: string, choices: readonly string[], value: string): string;
  invalidNumber(subject: string, value: string): string;
  belowMin(subject: string, min: number): string;
  aboveMax(subject: string, max: number): string;
  tooShort(subject: string, min: number): string;
  tooLong(subject: string, max: number): string;
  patternMismatch(subject: string, pattern: string, value: string): string;
  customInvalid(subject: string, detail: string): string;
  envInvalid(name: string, option: string, detail: string): string;

  /** Warnings. */
  deprecatedOption(option: string, reason?: string): string;
  deprecatedCommand(command: string, reason?: string): string;
}

/** The English catalog, used when a CLI declares none. */
export const defaultMessages: Messages = {
  usage: "USAGE",
  commands: "COMMANDS",
  arguments: "ARGUMENTS",
  options: "OPTIONS",
  inheritedOptions: "INHERITED OPTIONS",
  examples: "EXAMPLES",
  helpCommand: "show help for a command",
  helpHint: (cli) => `Run \`${cli} help <command>\` for a command's options.`,
  usageHint: (cli) => `Run \`${cli} help\` for usage.`,

  unknownOption: (option, suggestion) =>
    suggestion === undefined
      ? `unknown option '${option}'`
      : `unknown option '${option}' — did you mean '${suggestion}'?`,
  unknownCommand: (command, suggestion) =>
    suggestion === undefined
      ? `unknown command '${command}'`
      : `unknown command '${command}' — did you mean '${suggestion}'?`,
  missingOption: (label) => `option '${label}' is required`,
  missingArgument: (label) => `missing required argument '${label}'`,
  optionNeedsValue: (option) => `option '${option}' needs a value`,
  optionTakesNoValue: (option) => `'${option}' does not take a value`,
  optionDoesNotApply: (option, command) =>
    `option '${option}' does not apply to command '${command}'`,
  optionDoesNotApplyHint: (command) =>
    `Declare it on '${command}', or move it to the CLI-wide options.`,
  invalidChoice: (subject, choices, value) =>
    `${subject} must be one of ${choices.join(", ")} (got '${value}')`,
  invalidNumber: (subject, value) => `${subject} expects a number, got '${value}'`,
  belowMin: (subject, min) => `${subject} must be at least ${min}`,
  aboveMax: (subject, max) => `${subject} must be at most ${max}`,
  tooShort: (subject, min) => `${subject} must be at least ${min} characters`,
  tooLong: (subject, max) => `${subject} must be at most ${max} characters`,
  patternMismatch: (subject, pattern, value) =>
    `${subject} does not match ${pattern} (got '${value}')`,
  customInvalid: (subject, detail) => `${subject} is invalid: ${detail}`,
  envInvalid: (name, option, detail) =>
    `environment variable '${name}' for '${option}' is invalid: ${detail}`,

  deprecatedOption: (option, reason) =>
    `option '${option}' is deprecated${reason === undefined ? "" : `: ${reason}`}`,
  deprecatedCommand: (command, reason) =>
    `command '${command}' is deprecated${reason === undefined ? "" : `: ${reason}`}`,
};

/** Japanese catalog, ready to pass as `messages`. */
export const jaMessages: Messages = {
  usage: "使い方",
  commands: "コマンド",
  arguments: "引数",
  options: "オプション",
  inheritedOptions: "継承オプション",
  examples: "例",
  helpCommand: "コマンドのヘルプを表示",
  helpHint: (cli) => `\`${cli} help <command>\` で各コマンドのオプションを表示します。`,
  usageHint: (cli) => `\`${cli} help\` で使い方を表示します。`,

  unknownOption: (option, suggestion) =>
    suggestion === undefined
      ? `不明なオプション '${option}'`
      : `不明なオプション '${option}' — '${suggestion}' のことですか？`,
  unknownCommand: (command, suggestion) =>
    suggestion === undefined
      ? `不明なコマンド '${command}'`
      : `不明なコマンド '${command}' — '${suggestion}' のことですか？`,
  missingOption: (label) => `オプション '${label}' は必須です`,
  missingArgument: (label) => `必須の引数 '${label}' がありません`,
  optionNeedsValue: (option) => `オプション '${option}' には値が必要です`,
  optionTakesNoValue: (option) => `'${option}' は値を受け取りません`,
  optionDoesNotApply: (option, command) =>
    `オプション '${option}' はコマンド '${command}' には適用できません`,
  optionDoesNotApplyHint: (command) =>
    `'${command}' で宣言するか、CLI 全体のオプションに移動してください。`,
  invalidChoice: (subject, choices, value) =>
    `${subject} は ${choices.join(", ")} のいずれかである必要があります（'${value}' が指定されました）`,
  invalidNumber: (subject, value) => `${subject} には数値が必要です（'${value}' が指定されました）`,
  belowMin: (subject, min) => `${subject} は ${min} 以上である必要があります`,
  aboveMax: (subject, max) => `${subject} は ${max} 以下である必要があります`,
  tooShort: (subject, min) => `${subject} は ${min} 文字以上である必要があります`,
  tooLong: (subject, max) => `${subject} は ${max} 文字以下である必要があります`,
  patternMismatch: (subject, pattern, value) =>
    `${subject} は ${pattern} に一致しません（'${value}' が指定されました）`,
  customInvalid: (subject, detail) => `${subject} が不正です: ${detail}`,
  envInvalid: (name, option, detail) =>
    `環境変数 '${name}'（'${option}'）が不正です: ${detail}`,

  deprecatedOption: (option, reason) =>
    `オプション '${option}' は非推奨です${reason === undefined ? "" : `: ${reason}`}`,
  deprecatedCommand: (command, reason) =>
    `コマンド '${command}' は非推奨です${reason === undefined ? "" : `: ${reason}`}`,
};
