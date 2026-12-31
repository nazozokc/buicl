#!/usr/bin/env node
/* global console */
// Generate the Markdown documentation shipped inside the published packages.
// The VitePress sources under docs/ stay the single source of truth; this script
// rewrites them for offline use by agents and never edits the originals.

import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const docsRoot = join(root, "docs");
const docsSite = "https://nazozokc.github.io/buicl";

const targets = [
  {
    packageDir: "packages/full",
    pages: [
      "guide/getting-started",
      "guide/commands",
      "guide/arguments",
      "guide/globals",
      "guide/help-and-errors",
      "guide/completion",
      "guide/manpage",
      "guide/config",
      "guide/prompt",
      "guide/chat",
      "guide/render",
      "guide/testing",
      "guide/design",
      "api/reference",
      "examples/otenki",
    ],
    entryPoints: [
      ["@buicl/full", "declaration, parser, routing, help, errors, IO and width"],
      ["@buicl/full/testing", "captureIO, runCommand, helpSnapshot and promptStreams"],
      ["@buicl/full/config", "JSON configuration loading, saving and merging"],
      ["@buicl/full/prompt", "interactive prompts"],
      ["@buicl/full/chat", "inline AI-agent-style conversation UI with markdown and streaming"],
      ["@buicl/full/render", "tables, columns, logger and spinner"],
      ["@buicl/full/completion", "shell completion for bash, zsh, fish and powershell"],
      ["@buicl/full/manpage", "man page rendering"],
    ],
  },
  {
    packageDir: "packages/mini",
    pages: [
      "guide/getting-started",
      "guide/commands",
      "guide/arguments",
      "guide/globals",
      "guide/help-and-errors",
      "guide/design",
    ],
    note: "This package is `@buicl/mini` (core only). Prompts, configuration, rendering, shell completion, manpages and testing helpers live in `@buicl/full`.",
    replacements: [
      ["pnpm add @buicl/full", "pnpm add @buicl/mini"],
      ['from "@buicl/full"', 'from "@buicl/mini"'],
    ],
    entryPoints: [["@buicl/mini", "declaration, parser, routing, help and exit codes"]],
  },
];

const groupLabels = { guide: "Guide", api: "API reference", examples: "Examples" };
const groupOf = (page) => page.split("/")[0];

const applyReplacements = (content, replacements = []) =>
  replacements.reduce((text, [from, to]) => text.replaceAll(from, to), content);

const stripFrontmatter = (content) =>
  content.startsWith("---\n") ? content.replace(/^---\n[\s\S]*?\n---\n/, "") : content;

const titleOf = (content) => content.match(/^#\s+(.+)$/m)?.[1].trim() ?? "Untitled";

function summaryOf(content) {
  let inFence = false;
  for (const raw of content.split("\n")) {
    const line = raw.trim();
    if (line.startsWith("```")) {
      inFence = !inFence;
      continue;
    }
    if (inFence || line === "" || /^[#|>-]/.test(line)) continue;
    const plain = line
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/[*_]/g, "");
    const sentence = plain.split(/(?<=\.)\s/)[0] ?? plain;
    return sentence.length > 140 ? `${sentence.slice(0, 137)}...` : sentence;
  }
  return "Documentation page.";
}

function rewriteLinks(content, included) {
  return content.replace(/\]\((\/[^)\s]*)\)/g, (_match, href) => {
    const [rawPath, anchor] = href.split("#");
    const key = rawPath.replace(/^\/+|\/+$/g, "");
    const suffix = anchor ? `#${anchor}` : "";
    if (key === "") return `](${docsSite}/${suffix})`;
    const slug = included.get(key);
    if (slug) return `](./${slug}.md${suffix})`;
    if (!existsSync(join(docsRoot, `${key}.md`)) && !existsSync(join(docsRoot, key, "index.md"))) {
      throw new Error(`agent-docs: link ${href} does not resolve to a docs page`);
    }
    return `](${docsSite}/${key}${suffix})`;
  });
}

async function readPage(page) {
  const file = join(docsRoot, `${page}.md`);
  if (!existsSync(file)) throw new Error(`agent-docs: missing docs/${page}.md`);
  return stripFrontmatter(await readFile(file, "utf8"));
}

function renderIndex(target, pkg, pages) {
  const lines = [
    `# ${pkg.name}`,
    "",
    `> ${pkg.description}`,
    "",
    `- Version: ${pkg.version}`,
    "- Runtime: Node.js >= 22, ESM only",
    `- Docs site: ${docsSite}/`,
    "- Bundled docs: ./docs/",
  ];
  if (target.note) lines.push("", `> ${target.note}`);
  const groups = new Map();
  for (const entry of pages) {
    const group = groupOf(entry.page);
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(entry);
  }
  for (const [group, entries] of groups) {
    lines.push("", `## ${groupLabels[group] ?? group}`, "");
    for (const entry of entries) {
      lines.push(`- [${entry.title}](./docs/${entry.slug}.md): ${entry.summary}`);
    }
  }
  lines.push("", "## Full text", "", "- [llms-full.txt](./llms-full.txt): every page above in one file");
  return `${lines.join("\n")}\n`;
}

function renderFullText(pkg, pages) {
  const header = [
    `# ${pkg.name} documentation`,
    "",
    `> ${pkg.description}`,
    "",
    `Version ${pkg.version}. Generated from docs/ by scripts/agent-docs.mjs; do not edit.`,
    "",
  ].join("\n");
  const body = pages
    .map((entry) => `<!-- docs/${entry.page}.md -->\n\n${entry.content}`)
    .join("\n---\n\n");
  return `${header}\n${body}`;
}

function renderAgents(target, pkg) {
  const lines = [`# ${pkg.name}`, "", `${pkg.description}.`, ""];
  if (target.note) lines.push(`> ${target.note}`, "");
  lines.push("## Entry points", "");
  for (const [spec, description] of target.entryPoints) {
    lines.push(`- \`${spec}\` - ${description}`);
  }
  lines.push(
    "",
    "## Documentation",
    "",
    "- `llms.txt` - index of every bundled page",
    "- `llms-full.txt` - every page in one file",
    "- `docs/*.md` - one page per file",
    "- `dist/*.d.ts` - the authoritative API; prefer the types over prose",
    "",
    "## Rules for generated code",
    "",
    "- Declare the CLI with `defineCli`, `command` and `arg`; do not parse `process.argv` by hand.",
    "- `run()` returns an exit code and never calls `process.exit`; only `main()` touches `process`.",
    "- `help()` is a pure function that returns a string.",
    "- Keep zero runtime dependencies.",
    "",
  );
  return lines.join("\n");
}

for (const target of targets) {
  const packageDir = join(root, target.packageDir);
  const pkg = JSON.parse(await readFile(join(packageDir, "package.json"), "utf8"));

  const slugs = new Map();
  for (const page of target.pages) {
    const slug = page.split("/").at(-1);
    if ([...slugs.values()].includes(slug)) {
      throw new Error(`agent-docs: duplicate slug ${slug} in ${pkg.name}`);
    }
    slugs.set(page, slug);
  }

  const pages = [];
  for (const page of target.pages) {
    const source = (await readPage(page)).trimEnd() + "\n";
    pages.push({
      page,
      slug: slugs.get(page),
      title: titleOf(source),
      summary: summaryOf(source),
      content: applyReplacements(rewriteLinks(source, slugs), target.replacements),
    });
  }

  const outDir = join(packageDir, "docs");
  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });
  for (const entry of pages) {
    const header = `<!-- Generated from docs/${entry.page}.md by scripts/agent-docs.mjs. Do not edit. -->\n\n`;
    const note = target.note ? `> ${target.note}\n\n` : "";
    await writeFile(join(outDir, `${entry.slug}.md`), `${header}${note}${entry.content}`);
  }
  await writeFile(join(packageDir, "llms.txt"), renderIndex(target, pkg, pages));
  await writeFile(join(packageDir, "llms-full.txt"), renderFullText(pkg, pages));
  await writeFile(join(packageDir, "AGENTS.md"), renderAgents(target, pkg));

  console.log(`agent-docs: ${pkg.name} -> ${pages.length} pages`);
}
