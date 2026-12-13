import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/index.ts", "src/testing.ts", "src/config.ts", "src/prompt.ts"],
  outDir: "dist",
  format: ["esm"],
  platform: "node",
  dts: { tsc: { eager: true } },
  clean: true,
  deps: { alwaysBundle: [/^@buicl\//] },
  outExtensions: () => ({ js: ".js", dts: ".d.ts" }),
});
