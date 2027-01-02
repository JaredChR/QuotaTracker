import js from "@eslint/js";
import i18next from "eslint-plugin-i18next";
import jsxA11y from "eslint-plugin-jsx-a11y";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist", "src-tauri", "src/generated"] },
  js.configs.recommended,
  { files: ["phone/*.js"], languageOptions: { globals: globals.browser } },
  { files: ["phone/test/*.mjs"], languageOptions: { globals: globals.node } },
  {
    files: ["**/*.{ts,tsx}"],
    extends: [...tseslint.configs.strictTypeChecked],
    languageOptions: { parserOptions: { projectService: true } },
  },
  {
    files: ["src/**/*.tsx"],
    ignores: ["**/*.test.tsx"],
    extends: [jsxA11y.flatConfigs.strict, i18next.configs["flat/recommended"]],
    plugins: { "react-hooks": reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // The pattern of the W3C for a calendar.
      "jsx-a11y/no-noninteractive-element-to-interactive-role": [
        "error",
        { table: ["grid"], td: ["gridcell"] },
      ],
      // And the one for tabs: https://www.w3.org/WAI/ARIA/apg/patterns/tabs/
      "jsx-a11y/no-noninteractive-tabindex": ["error", { tags: [], roles: ["tabpanel"] }],
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-globals": [
        "error",
        { name: "fetch", message: "Network access belongs in Rust." },
        { name: "localStorage", message: "Persistence belongs in Rust." },
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
          message: "Raw HTML is forbidden.",
        },
      ],
    },
  },
  {
    files: ["isolation/**/*.js"],
    languageOptions: { globals: globals.browser, sourceType: "script" },
  },
);
