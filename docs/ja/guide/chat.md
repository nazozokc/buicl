# チャット UI

`@buicl/full/chat` は、AI エージェント系 CLI でおなじみのインライン会話画面を提供します。ユーザー / アシスタント / ツールのメッセージが流れるトランスクリプト、Markdown 描画、トークン単位のストリーミング、ツール呼び出しカード、スラッシュコマンド、入力履歴、複数行コンポーザを備えます。

**プロバイダ非依存**です。会話状態の管理と描画は buicl が行い、各アシスタント応答は利用者が渡すハンドラが供給します。HTTP クライアントや SDK、ランタイム依存は一切追加されません。同じモジュールが任意のストリームで動き、パイプやキャプチャ時の出力も決定論的です。

```ts
import { chat } from "@buicl/full/chat";

await chat({
  handler: async (input, ctl) => {
    ctl.toolStart({ name: "search_docs", args: { query: input } });
    for await (const chunk of streamFromYourModel(input)) {
      ctl.delta(chunk); // アシスタント本文に追記
    }
  },
});
```

## `chat(options)`

```ts
interface ChatOptions {
  handler: ChatHandler;                 // 各アシスタントターンを供給
  commands?: readonly SlashCommand[];  // 追加スラッシュコマンド
  history?: readonly string[];          // ↑履歴の初期値
  welcome?: string;                     // 最初に出す Markdown バナー
  markdown?: boolean;                   // アシスタント Markdown を描画（既定 true）
  width?: number;                       // 端末幅を上書き
  color?: boolean;                      // 色判定を上書き
  theme?: Partial<ChatTheme>;           // グリフ・インデント・上限・スピナー
  hints?: boolean;                      // コンポーザのキーヒント表示（TTY）
  input?: Readable;
  output?: Writable;
}

interface ChatResult {
  exitReason: "exit" | "eof" | "interrupt";
  items: readonly ChatItem[];
  history: readonly string[];
}
```

`chat()` は `process.exit` を呼びません。`/exit` 実行、空コンポーザでの Ctrl-D、標準入力の終了、または Ctrl-C の2回押しで復帰します。

## ハンドラと `ChatController`

```ts
type ChatHandler = (input: string, ctl: ChatController) => void | Promise<void>;

interface ChatController {
  readonly signal: AbortSignal;         // Ctrl-C / Esc で中断
  delta(text: string): void;            // アシスタント本文に追記
  toolStart(call: ToolStart): string;   // ツールカードを開き id を返す
  toolEnd(call: ToolEnd): void;         // ツールカードを閉じる
  notice(text: string, tone?: "info" | "error"): void;
}
```

- `delta()` は1つのストリーミング中アシスタントメッセージに追記します。最初の delta でメッセージが開きます。ツール呼び出しは現在の本文区間を閉じるため、ツール前後の本文はイベント順に別メッセージとして描画されます。
- `toolStart({ name, id?, args? })` は呼び出し id を返します（省略時は内部 id を生成）。`args` は1行に圧縮され、幅に合わせて切り詰められます。
- `toolEnd({ id, ok?, result? })` はカードを `done` / `error` にし、結果本文を行数上限付きで表示します。
- ハンドラが例外を投げてもループは落ちず、エラー通知として描画されます。

```ts
await chat({
  async handler(input, ctl) {
    const id = ctl.toolStart({ name: "read_file", args: { path: "a.ts" } });
    const content = await fs.readFile("a.ts", "utf8");
    ctl.toolEnd({ id, result: content });
    ctl.delta(`Read ${content.length} chars for “${input}”.`);
  },
});
```

## スラッシュコマンド

`/help` / `/clear` / `/exit`（エイリアス `/quit` `/q` `/?`）は組み込みです。`commands` で独自コマンドを追加できます。

```ts
import type { SlashCommand } from "@buicl/full/chat";

const model: SlashCommand = {
  name: "model",
  description: "モデルを表示・切替",
  run(args) {
    if (args) return { type: "notice", text: `model set to ${args}` };
    return { type: "notice", text: "current model: demo-1" };
  },
};

await chat({ commands: [model], handler });
```

コマンドは `{ type: "continue" }` / `{ type: "clear" }` / `{ type: "exit" }` / `{ type: "notice", text, tone? }` のいずれかを返します。未知の `/name` はエラー通知を出してセッションを継続します。TTY では `/` を入力すると絞り込みメニューが出て、Tab で先頭候補を補完します。

## コンポーザのキー操作（TTY）

| キー | 動作 |
| --- | --- |
| Enter | 送信 |
| Ctrl-J（`\n`） | 改行を挿入（複数行ドラフト） |
| ↑ / ↓ | ドラフト内の行移動。先頭/最終行では履歴を移動 |
| ← / →、Home / End、Delete、Backspace | 書記素単位の編集 |
| Ctrl-A / E / U / W / K | 行編集 |
| Tab | 表示中のスラッシュコマンドを補完 |
| Ctrl-C | ドラフト非空なら消去。空なら2回で終了 |
| Ctrl-D | ドラフトが空のとき終了 |
| ストリーミング中の Esc / Ctrl-C | `ctl.signal` 経由でターンを中断 |

## パイプ・テスト・非 TTY 出力

入力または出力が TTY でない場合（パイプ・CI・キャプチャテスト）、ループは通常の行入力を使います。1行が1メッセージで、行末の `\` は次の行へ継続し、カーソル制御やスピナーフレームは出力しません。確定したブロックを1回ずつ出力するため、出力は決定論的です。

```ts
import { promptStreams } from "@buicl/full/testing";
import { chat } from "@buicl/full/chat";

const io = promptStreams("hello\n/exit\n");
await chat({
  input: io.input,
  output: io.output,
  color: false,
  handler: (_text, ctl) => ctl.delta("hi"),
});
expect(io.written()).toContain("hi");
```

raw キー挙動は、TTY 風ストリーム（`isTTY = true` と `setRawMode` スタブ）で `chat()` を動かしてキー列を書き込み、送信ターンと `/exit` の間で短い tick を待って検証します。ターン実行中に届いたキーは中断用を除いて読み捨てられることに注意してください。

## 純粋レンダラと状態

ループは純粋関数の薄い殻です。対話ループを回さずにトランスクリプトを描画できます。

```ts
import {
  createChatState,
  reduceChat,
  renderTranscript,
  renderMarkdown,
} from "@buicl/full/chat";

let state = createChatState();
state = reduceChat(state, { type: "submit", text: "hi" });
state = reduceChat(state, { type: "assistantStart" });
state = reduceChat(state, { type: "delta", text: "**bold**" });
state = reduceChat(state, { type: "assistantFinish" });

console.log(renderTranscript(state.items, { width: 80, color: false }));
console.log(renderMarkdown("# Title\n\n- one\n- two"));
```

公開物には `renderMarkdown` / `renderInline` / `renderTranscript` / `renderItem` / `renderComposer` / `renderWelcome` / `tailLines` / `truncate`、`createChatState` / `reduceChat` / `composerKey` / `createCommands` / `resolveSlash` / `matchCommands` / `defaultTheme` / `resolveTheme` があります。

## Markdown サブセット

見出し（`#`〜`######`）、段落（単一改行を保持）、順序なし/順序付きリスト（2スペースの入れ子）、フェンスコードブロック（言語ラベルと左バー付き）、引用、水平線、インラインの `` `code` `` / `**bold**` / `*italic*` / `[label](url)` をサポートします。幅は core の width ヘルパーで端末セル単位に計測するため、CJK や絵文字も正しく折り返されます。

## Rust

`buicl` クレートの `chat` feature（既定 feature に含まれる）は、Rust 流の会話状態・reducer・スラッシュコマンド判定・コンポーザのキー対応・端末向け Markdown / トランスクリプト描画を提供します。これは純粋な構成要素 API です。Rust クレートには、TypeScript パッケージの `chat()` オーケストレーションループや非同期ストリーミングハンドラは現時点でありません。
