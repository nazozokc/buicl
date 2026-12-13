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

## 出力の規則

- グローバルオプションはルートに 1 回だけ出る
- 各コマンド固有のオプションはその `.SS` セクションにだけ出る
- hidden コマンドは既定で除外
- `date` を省略すると空になり、同じ宣言からは常に同じ出力になる
