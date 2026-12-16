import js from "@eslint/js";
import ts from "typescript-eslint";
import globals from "globals";
export default [
  {
    ignores: [
      "dist/**",
      "test-results/**",
      "playwright-report/**",
      ".wrangler/**",
    ],
  },
  js.configs.recommended,
  ...ts.configs.recommended,
  { languageOptions: { globals: globals.browser } },
  { files: ["*.js"], languageOptions: { globals: globals.node } },
];
