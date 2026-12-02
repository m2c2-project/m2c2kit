// @ts-check
import globals from "globals";
import eslint from "@eslint/js";
import tseslint from "typescript-eslint";
import eslintConfigPrettier from "eslint-config-prettier";
import { defineConfig } from "eslint/config";

export default defineConfig([
  {
    ignores: [
      "**/coverage/**",
      "**/dist/**",
      "**/dist-webview/**",
      "**/build/**",
      "examples/no-js-bundler-development/lib/**",
      "examples/android-simple-webview/**",
      "packages/build-helpers/src/__tests__/dist-test/**",
      "website/static/m2c2kit/modules/**",
      "integration-tests/cli-test/tests/**",
      "**/scratch/**",
      "**/scratch-build/**",
      "packages/schematics/src/new/files/**", // these are templates, not source code
      "packages/schematics/src/**/*.js", // build files, not source code
      "packages/schematics/src/**/*.d.ts", // build files, not source code
      "packages/schematics/types/**", // build files, not source code
      // ignore these to avoid typescript-eslint warnings about too many
      // out of project default files
      "packages/*/src/runner.ts",
    ],
  },

  eslint.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,

  // Rules for all JS/TS files
  {
    files: ["**/*.mjs", "**/*.js", "**/*.ts", "**/*.tsx"],
    rules: {
      "@typescript-eslint/no-non-null-assertion": "error",
      "@typescript-eslint/ban-ts-comment": [
        "error",
        {
          "ts-expect-error": "allow-with-description",
          "ts-ignore": true,
          "ts-nocheck": true,
          "ts-check": false,
          minimumDescriptionLength: 10,
        },
      ],
      "@typescript-eslint/no-dynamic-delete": "error",
      "@typescript-eslint/no-extraneous-class": "error",
      "@typescript-eslint/no-useless-constructor": "error",
      "@typescript-eslint/prefer-literal-enum-member": "error",
      "@typescript-eslint/unified-signatures": "error",
    },
  },
  {
    files: [
      "scripts/**/*.mjs",
      "packages/*/scripts/**/*.mjs",
      "packages/*/rolldown*.mjs",
      "packages/*/rollup.config.{js,mjs}",
      "packages/assessments-registry/build.mjs",
      "eslint.config.mjs",
      ".prettierrc.mjs",
    ],
    languageOptions: {
      globals: globals.nodeBuiltin,
    },
  },
  {
    files: ["examples/no-js-bundler-development/**/*.js"],
    languageOptions: {
      globals: globals.browser,
    },
  },
  {
    files: ["packages/build-helpers/assets/sw.js"],
    languageOptions: {
      globals: globals.serviceworker,
    },
  },
  {
    files: ["packages/*/src/__tests__/browser/**/*.mjs"],
    languageOptions: {
      globals: {
        ...globals.nodeBuiltin,
        ...globals.browser,
      },
    },
  },  

  // Enable TypeScript projectService ONLY on .ts / .tsx files
  {
    files: ["**/*.ts", "**/*.tsx"],
    rules: {
      "@typescript-eslint/no-unsafe-member-access": "off",
      "@typescript-eslint/no-unsafe-call": "off",
      "@typescript-eslint/no-unsafe-argument": "off",
      "@typescript-eslint/no-unsafe-assignment": "off",
      "@typescript-eslint/no-unsafe-return": "off",
    },
    languageOptions: {
      parserOptions: {
        projectService: {
          allowDefaultProject: [
            "jest.config.ts",
            "jest.setup.ts",
            "integration-tests/cli-test/playwright.config.ts",
          ],
          defaultProject: "./tsconfig.json",
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },

  // Disable type-aware rules on plain JavaScript files
  {
    files: ["**/*.js", "**/*.mjs", "**/*.cjs"],
    ...tseslint.configs.disableTypeChecked,
  },

  eslintConfigPrettier,
]);
