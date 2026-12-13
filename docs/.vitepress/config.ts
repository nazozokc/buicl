import { defineConfig } from "vitepress";

const base = process.env.DOCS_BASE ?? "/";

export default defineConfig({
  base,
  lang: "ja",
  title: "eazcli",
  description: "ゼロ依存・型安全な CLI ツールキット",
  cleanUrls: true,
  lastUpdated: true,
  head: [["link", { rel: "icon", href: `${base}logo.svg`, type: "image/svg+xml" }]],
  themeConfig: {
    logo: `${base}logo.svg`,
    nav: [
      { text: "ガイド", link: "/guide/getting-started" },
      { text: "API", link: "/api/reference" },
      { text: "例", link: "/examples/otenki" },
    ],
    sidebar: [
      {
        text: "ガイド",
        items: [
          { text: "はじめに", link: "/guide/getting-started" },
          { text: "コマンド", link: "/guide/commands" },
          { text: "引数", link: "/guide/arguments" },
          { text: "共通オプション", link: "/guide/globals" },
          { text: "ヘルプとエラー", link: "/guide/help-and-errors" },
          { text: "シェル補完", link: "/guide/completion" },
          { text: "manpage", link: "/guide/manpage" },
          { text: "設定ファイル", link: "/guide/config" },
          { text: "プロンプト", link: "/guide/prompt" },
          { text: "テスト", link: "/guide/testing" },
          { text: "設計方針", link: "/guide/design" },
        ],
      },
      {
        text: "リファレンス",
        items: [{ text: "公開 API", link: "/api/reference" }],
      },
      {
        text: "例",
        items: [{ text: "otenki", link: "/examples/otenki" }],
      },
    ],
    outline: { level: [2, 3], label: "目次" },
    socialLinks: [{ icon: "github", link: "https://github.com/nazozokc/eazcli" }],
    editLink: {
      pattern: "https://github.com/nazozokc/eazcli/edit/main/docs/:path",
      text: "このページを編集",
    },
    footer: { message: "MIT License", copyright: "© nazozokc" },
    docFooter: { prev: "前へ", next: "次へ" },
    lastUpdated: { text: "最終更新" },
    darkModeSwitchLabel: "テーマ",
    sidebarMenuLabel: "メニュー",
    returnToTopLabel: "トップへ戻る",
    search: {
      provider: "local",
      options: {
        translations: {
          button: { buttonText: "検索", buttonAriaLabel: "検索" },
          modal: {
            noResultsText: "結果が見つかりません",
            resetButtonTitle: "リセット",
            footer: { selectText: "選択", navigateText: "移動", closeText: "閉じる" },
          },
        },
      },
    },
  },
});
