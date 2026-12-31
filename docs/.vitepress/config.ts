import { defineConfig } from "vitepress";

const base = process.env.DOCS_BASE ?? "/";

const enThemeConfig = {
  nav: [
    { text: "TypeScript", link: "/typescript/" },
    { text: "Rust", link: "/rust/" },
    { text: "Which to choose", link: "/comparison" },
    { text: "Guide", link: "/guide/getting-started" },
    { text: "API", link: "/api/reference" },
    { text: "Examples", link: "/examples/otenki" },
  ],
  sidebar: [
    {
      text: "Guide",
      items: [
        { text: "Getting started", link: "/guide/getting-started" },
        { text: "Commands", link: "/guide/commands" },
        { text: "Arguments", link: "/guide/arguments" },
        { text: "Global options", link: "/guide/globals" },
        { text: "Help and errors", link: "/guide/help-and-errors" },
        { text: "Shell completion", link: "/guide/completion" },
        { text: "manpage", link: "/guide/manpage" },
        { text: "Configuration", link: "/guide/config" },
        { text: "Plugins", link: "/guide/plugins" },
        { text: "Prompts", link: "/guide/prompt" },
        { text: "Chat UI", link: "/guide/chat" },
        { text: "Rendering", link: "/guide/render" },
        { text: "Testing", link: "/guide/testing" },
        { text: "Design", link: "/guide/design" },
      ],
    },
    {
      text: "Reference",
      items: [{ text: "Public API", link: "/api/reference" }],
    },
    {
      text: "Examples",
      items: [{ text: "otenki", link: "/examples/otenki" }],
    },
  ],
  outline: { level: [2, 3], label: "On this page" },
  docFooter: { prev: "Previous", next: "Next" },
  lastUpdated: { text: "Last updated" },
  darkModeSwitchLabel: "Theme",
  sidebarMenuLabel: "Menu",
  returnToTopLabel: "Return to top",
  editLink: {
    pattern: "https://github.com/nazozokc/buicl/edit/main/docs/:path",
    text: "Edit this page",
  },
  search: {
    provider: "local",
    options: {
      translations: {
        button: { buttonText: "Search", buttonAriaLabel: "Search" },
        modal: {
          noResultsText: "No results found",
          resetButtonTitle: "Reset",
          footer: { selectText: "Select", navigateText: "Navigate", closeText: "Close" },
        },
      },
    },
  },
};

const jaThemeConfig = {
  nav: [
    { text: "TypeScript", link: "/ja/typescript/" },
    { text: "Rust", link: "/ja/rust/" },
    { text: "どちらを選ぶ", link: "/ja/comparison" },
    { text: "ガイド", link: "/ja/guide/getting-started" },
    { text: "API", link: "/ja/api/reference" },
    { text: "例", link: "/ja/examples/otenki" },
  ],
  sidebar: [
    {
      text: "ガイド",
      items: [
        { text: "はじめに", link: "/ja/guide/getting-started" },
        { text: "コマンド", link: "/ja/guide/commands" },
        { text: "引数", link: "/ja/guide/arguments" },
        { text: "共通オプション", link: "/ja/guide/globals" },
        { text: "ヘルプとエラー", link: "/ja/guide/help-and-errors" },
        { text: "シェル補完", link: "/ja/guide/completion" },
        { text: "manpage", link: "/ja/guide/manpage" },
        { text: "設定ファイル", link: "/ja/guide/config" },
        { text: "プラグイン", link: "/ja/guide/plugins" },
        { text: "プロンプト", link: "/ja/guide/prompt" },
        { text: "チャット UI", link: "/ja/guide/chat" },
        { text: "描画", link: "/ja/guide/render" },
        { text: "テスト", link: "/ja/guide/testing" },
        { text: "設計方針", link: "/ja/guide/design" },
      ],
    },
    {
      text: "リファレンス",
      items: [{ text: "公開 API", link: "/ja/api/reference" }],
    },
    {
      text: "例",
      items: [{ text: "otenki", link: "/ja/examples/otenki" }],
    },
  ],
  outline: { level: [2, 3], label: "目次" },
  docFooter: { prev: "前へ", next: "次へ" },
  lastUpdated: { text: "最終更新" },
  darkModeSwitchLabel: "テーマ",
  sidebarMenuLabel: "メニュー",
  returnToTopLabel: "トップへ戻る",
  editLink: {
    pattern: "https://github.com/nazozokc/buicl/edit/main/docs/:path",
    text: "このページを編集",
  },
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
};

export default defineConfig({
  base,
  lang: "en",
  title: "buicl",
  description: "Zero-dependency, type-safe CLI toolkit",
  cleanUrls: true,
  lastUpdated: true,
  transformPageData(pageData) {
    if (pageData.relativePath.startsWith("typescript/") ||
        pageData.relativePath.startsWith("ja/typescript/")) {
      pageData.frontmatter.langTheme = "typescript";
    } else if (pageData.relativePath.startsWith("rust/") ||
               pageData.relativePath.startsWith("ja/rust/")) {
      pageData.frontmatter.langTheme = "rust";
    }
  },
  head: [["link", { rel: "icon", href: `${base}logo.svg`, type: "image/svg+xml" }]],
  locales: {
    root: { label: "English", lang: "en" },
    ja: {
      label: "日本語",
      lang: "ja",
      title: "buicl",
      description: "ゼロ依存・型安全な CLI ツールキット",
      themeConfig: jaThemeConfig,
    },
  },
  themeConfig: {
    ...enThemeConfig,
    logo: "/logo.svg",
    socialLinks: [{ icon: "github", link: "https://github.com/nazozokc/buicl" }],
    footer: { message: "MIT License", copyright: "© nazozokc" },
  },
});
