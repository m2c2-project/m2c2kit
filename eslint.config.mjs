// @ts-check
import globals from "globals";
import eslint from "@eslint/js";
import tseslint from "typescript-eslint";
import eslintConfigPrettier from "eslint-config-prettier";
import { defineConfig } from "eslint/config";

export default defineConfig([
  eslint.configs.recommended,
  ...tseslint.configs.strict,
  eslintConfigPrettier,
  {
    files: ["**/*.mjs", "**/*.js", "**/*.ts", "**/*.tsx"],
    languageOptions: {
      parserOptions: {
        projectService: {
          allowDefaultProject: [
            "*.mjs",
            ".*.mjs",
            "jest.config.ts",
            "jest.setup.ts",
            "integration-tests/cli-test/playwright.config.ts",
          ],
          defaultProject: "./tsconfig.json",
        },
        tsconfigRootDir: import.meta.dirname,
      },
      globals: {
        ...globals.node,
        ...globals.browser,
      },
    },
  },
  {
    ignores: [
      "**/dist/",
      "**/dist-webview/",
      "**/build/",
      "examples/no-js-bundler-development/lib/",
      "packages/build-helpers/src/__tests__/dist-test",
      "website/static/m2c2kit/modules",
      "integration-tests/cli-test/tests/*",
      // ignore these to avoid typescript-eslint warnings about too many
      // out of project default files
      "scripts/*.mjs",
      "packages/*/*.mjs",
      "packages/*/src/runner.ts",
      "packages/*/src/__tests__/*.ts",
      "packages/schematics/scripts/*.mjs",
    ],
  },
]);
