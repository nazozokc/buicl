---
layout: home

hero:
  name: buicl
  text: 宣言ひとつで CLI を組み立てる
  tagline: ゼロ依存・型安全な CLI ツールキット。コマンドツリーを一度宣言すれば、パース・検証・ヘルプ・終了コードはすべてその宣言から導出される。
  image:
    src: /logo.svg
    alt: buicl
  actions:
    - theme: brand
      text: はじめに
      link: /ja/guide/getting-started
    - theme: alt
      text: GitHub
      link: https://github.com/nazozokc/buicl

features:
  - title: ランタイム依存ゼロ
    details: Node 標準のみ。node:util の parseArgs も使わない（サブコマンド・短オプション束・--no-x を扱えないため）。
  - title: 宣言が唯一の真実
    details: 型推論・パース・検証・ヘルプが同じ宣言から出る。定義と実装がずれない。
  - title: run() は終了コードを返すだけ
    details: process.exit を呼ばないので、テストにモックが要らない。main() だけが process に触れる。
  - title: ヘルプは純関数
    details: cli.help() が文字列を返す。テスト・ドキュメント生成・manpage 生成に使い回せる。
  - title: 日本語と絵文字の幅を測る
    details: East Asian Width と結合文字を自前実装。padEnd による列ズレがない。
  - title: 定義時に落ちる
    details: short 重複、予約名、required と default の矛盾、可変長位置引数の位置などは import 時点で例外。
---

## 実装を選ぶ

- [TypeScript](/ja/typescript/) — Node.js 向け API。型推論と非同期プロンプトに対応します。
- [Rust](/ja/rust/) — Cargo feature で機能を選択できる同期 API です。
