# manpage

`cli.manpage(options?)` は CLI 全体を 1 ページの roff として返します。`--help` と同じ宣言から生成され、現在時刻には依存しません。

```ts
const page = cli.manpage({
  section: 1,
  date: "2026-12-13",
  source: "notes 1.0.0",
});
```

生成結果はビルドスクリプトや専用サブコマンドから標準出力に出します。

```ts
process.stdout.write(cli.manpage());
```

## オプション

| オプション | 既定値 | 意味 |
| --- | --- | --- |
| `section` | `1` | マニュアルのセクション番号 |
| `date` | 空 | ヘッダの日付。空なら出力は決定論的 |
| `source` | `name version` | ヘッダの source |
| `manual` | CLI 名 | ヘッダの manual 名 |
| `includeHidden` | `false` | hidden コマンドを含める |
| `files` | なし | FILES セクションの `[パス, 説明]` |

## 出力の規則

- グローバルオプションはルートに 1 回だけ出る
- 各コマンド固有のオプションはその `.SS` セクションにだけ出る
- examples はルートと各コマンドの両方で描画され、custom オプションは `placeholder` を値のラベルに使う
- hidden コマンドは既定で除外
- `date` を省略すると空になり、同じ宣言からは常に同じ出力になる

## 組み込みコマンドとサブパス

`@buicl/full` の `defineCli` は非表示の `manpage` コマンドを追加するので、CLI 自身がページを出力できます:

```sh
my-cli manpage > my-cli.1
```

レンダラは直接も使えます:

```ts
import { renderManpage } from "@buicl/full/manpage";
```

`RunContext.manpage(options?)` で、自前のコマンドから `cli.manpage` と同じオプションで呼べます。
