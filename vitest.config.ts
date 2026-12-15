import { defineConfig } from "vitest/config";

// One root config runs every workspace package as a project, so coverage is
// measured and gated across the whole toolkit instead of per package.
export default defineConfig({
  test: {
    projects: ["packages/*"],
    coverage: {
      provider: "v8",
      include: ["packages/*/src/**/*.ts"],
      reporter: ["text", "lcov"],
      // Just below the measured values, so regressions fail CI without making
      // ordinary refactors trip the gate.
      thresholds: {
        statements: 91,
        branches: 84,
        functions: 92,
        lines: 92,
      },
    },
  },
});
