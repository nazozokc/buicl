import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/index.ts"],
  outDir: "dist",
  format: ["esm"],
  platform: "node",
  dts: true,
  clean: true,
  deps: { alwaysBundle: [/^@buicl\//] },
  outExtensions: () => ({ js: ".js", dts: ".d.ts" }),
});
