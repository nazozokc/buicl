import js from "@eslint/js";
import stylistic from "@stylistic/eslint-plugin";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["docs/**", "**/dist/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    plugins: { stylistic },
    rules: {
      "stylistic/indent": [
        "error",
        2,
        {
          SwitchCase: 1,
          ignoredNodes: [
            "TSUnionType",
            "TSIntersectionType",
            "TSUnionType > ObjectExpression",
            "ConditionalExpression",
          ],
        },
      ],
      "stylistic/quotes": ["error", "double", { avoidEscape: true, allowTemplateLiterals: "always" }],
      "stylistic/semi": ["error", "always"],
      "stylistic/comma-dangle": ["error", "always-multiline"],
      "stylistic/brace-style": ["error", "1tbs", { allowSingleLine: true }],
      "stylistic/arrow-parens": ["error", "always"],
      "stylistic/keyword-spacing": "error",
      "stylistic/space-infix-ops": "error",
      "stylistic/eol-last": "error",
      "stylistic/no-trailing-spaces": "error",
      "stylistic/no-multiple-empty-lines": ["error", { max: 1, maxBOF: 0, maxEOF: 0 }],
      "stylistic/max-len": [
        "error",
        {
          code: 100,
          ignoreUrls: true,
          ignoreStrings: true,
          ignoreTemplateLiterals: true,
          ignoreRegExpLiterals: true,
        },
      ],
    },
  },
  {
    files: ["packages/core/test/types.test.ts"],
    rules: { "@typescript-eslint/no-unused-vars": "off" },
  },
);
