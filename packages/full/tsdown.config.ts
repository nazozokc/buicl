import { defineConfig } from "tsdown";

export default defineConfig({
  entry: [
    "src/index.ts",
    "src/testing.ts",
    "src/config.ts",
    "src/prompt.ts",
    "src/chat.ts",
    "src/render.ts",
    "src/completion.ts",
    "src/manpage.ts",
  ],
  outDir: "dist",
  format: ["esm"],
  platform: "node",
  minify: true,
  dts: { tsc: { eager: true } },
  clean: true,
  deps: { alwaysBundle: [/^@buicl\//] },
  outExtensions: () => ({ js: ".js", dts: ".d.ts" }),
});
