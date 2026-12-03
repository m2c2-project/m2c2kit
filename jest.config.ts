import type { JestConfigWithTsJest } from "ts-jest";
import { jsWithTsESM } from "ts-jest/presets/index.js";

const isCI = process.env.CI === "true";

const jestConfig: JestConfigWithTsJest = {
  // Set maxWorkers to a lower value for CI environments to prevent CPU
  // overload in GitHub Actions.
  maxWorkers: isCI ? 3 : "50%",
  setupFilesAfterEnv: ["<rootDir>/jest.setup.ts"],

  extensionsToTreatAsEsm: [".ts"],
  collectCoverage: true,
  collectCoverageFrom: [
    "packages/core/src/**/*.{js,jsx,ts,tsx}",
    "packages/addons/src/**/*.{js,jsx,ts,tsx}",
    "packages/session/src/**/*.{js,jsx,ts,tsx}",
    "packages/survey/src/**/*.{js,jsx,ts,tsx}",
    "packages/physics/src/**/*.{js,jsx,ts,tsx}",
    "packages/data-calc/src/**/*.{js,jsx,ts,tsx}",
    "packages/db/src/**/*.{js,jsx,ts,tsx}",
    "packages/upload/src/**/*.{js,jsx,ts,tsx}",
    // This re-exports from other files in the package, no need to test
    "!packages/data-calc/src/index.ts",
    "packages/assessment-color-shapes/src/**/*.{js,jsx,ts,tsx}",
    "packages/assessment-symbol-search/src/**/*.{js,jsx,ts,tsx}",
    "packages/assessment-grid-memory/src/**/*.{js,jsx,ts,tsx}",
    "packages/assessment-color-dots/src/**/*.{js,jsx,ts,tsx}",
    /**
     * The next two files are excluded from coverage because they are
     * related to how the physics package does module augmentation of
     * the @m2c2kit/core package. This was causing Jest failures when
     * these two files were included in the coverage report.
     */
    "!packages/physics/src/index.ts",
    "!packages/physics/src/M2NodeExtended.ts",
    "packages/build-helpers/src/**/*.{js,jsx,ts,tsx}",
    "!**/src/__tests__/**",
    "!**/src/runner.ts",
    "!**/*.d.ts",
  ],
  verbose: true,
  projects: [
    {
      displayName: { name: "@m2c2kit/core", color: "blue" },
      roots: ["<rootDir>/packages/core"],
      moduleFileExtensions: ["ts", "tsx", "js", "jsx"],
      testMatch: [
        "<rootDir>/packages/core/src/__tests__/**/*.(spec|test).(ts|tsx|js)",
      ],
      testPathIgnorePatterns: [
        "build",
        "TestHelpers.ts",
        // these browser tests use Playwright, not Jest, so we ignore them
        "/__tests__/browser/",
      ],
      transform: {
        "^.+\\.tsx?$": [
          "ts-jest",
          {
            useESM: true,
            testLocationInResults: false,
            tsconfig: "<rootDir>/packages/core/src/__tests__/tsconfig.json",
            /**
             * @m2c2kit/core uses import.meta, and this is not supported
             * easily in jest. To avoid errors, we use the
             * ts-jest-mock-import-meta package, which will transform usage
             * of import.meta to a predefined mocked value. TS1343 is the
             * warning that is generated when import.meta is used in an
             * unsupported environment, and we suppress that.
             *
             * We do the same for @m2c2kit/session, @m2c2kit/survey,
             * and @m2c2kit/physics because they import @m2c2kit/core.
             */
            diagnostics: {
              ignoreCodes: [1343],
            },
            astTransformers: {
              before: [
                {
                  path: "ts-jest-mock-import-meta",
                  options: {
                    metaObjectReplacement: { url: "https://www.url.com" },
                  },
                },
              ],
            },
          },
        ],
      },
      testEnvironment: "jsdom",
      moduleNameMapper: {
        "@m2c2kit/(.*)$": "<rootDir>/packages/$1/src",
      },
    },
    {
      displayName: { name: "@m2c2kit/addons", color: "magenta" },
      roots: ["<rootDir>/packages/addons"],
      moduleFileExtensions: ["ts", "tsx", "js", "jsx"],
      testMatch: [
        "<rootDir>/packages/addons/src/__tests__/**/*.(spec|test).(ts|tsx|js)",
      ],
      testPathIgnorePatterns: ["/__tests__/browser/"],
      transform: {
        "^.+\\.tsx?$": [
          "ts-jest",
          {
            useESM: true,
            testLocationInResults: false,
            tsconfig: "<rootDir>/packages/addons/src/__tests__/tsconfig.json",
            diagnostics: {
              ignoreCodes: [1343],
            },
            astTransformers: {
              before: [
                {
                  path: "ts-jest-mock-import-meta",
                  options: {
                    metaObjectReplacement: { url: "https://www.url.com" },
                  },
                },
              ],
            },
          },
        ],
      },
      testEnvironment: "jsdom",
      moduleNameMapper: {
        "@m2c2kit/(.*)$": "<rootDir>/packages/$1/src",
      },
    },
    {
      displayName: { name: "@m2c2kit/session", color: "yellow" },
      roots: ["<rootDir>/packages/session"],
      moduleFileExtensions: ["ts", "tsx", "js", "jsx"],
      testMatch: [
        "<rootDir>/packages/session/src/__tests__/**/*.(spec|test).(ts|tsx|js)",
      ],
      testPathIgnorePatterns: ["build", "TestHelpers.ts"],
      transform: {
        "^.+\\.tsx?$": [
          "ts-jest",
          {
            useESM: true,
            testLocationInResults: false,
            tsconfig: "<rootDir>/packages/session/src/__tests__/tsconfig.json",
            diagnostics: {
              ignoreCodes: [1343],
            },
            astTransformers: {
              before: [
                {
                  path: "ts-jest-mock-import-meta",
                  options: {
                    metaObjectReplacement: { url: "https://www.url.com" },
                  },
                },
              ],
            },
          },
        ],
      },
      testEnvironment: "jsdom",
      moduleNameMapper: {
        "@m2c2kit/(.*)$": "<rootDir>/packages/$1/src",
      },
    },
    {
      displayName: { name: "@m2c2kit/survey", color: "cyan" },
      roots: ["<rootDir>/packages/survey"],
      moduleFileExtensions: ["ts", "tsx", "js", "jsx"],
      testMatch: [
        "<rootDir>/packages/survey/src/__tests__/**/*.(spec|test).(ts|tsx|js)",
      ],
      testPathIgnorePatterns: ["build", "TestHelpers.ts"],
      transform: {
        "^.+\\.tsx?$": [
          "ts-jest",
          {
            useESM: true,
            testLocationInResults: false,
            tsconfig: "<rootDir>/packages/survey/src/__tests__/tsconfig.json",
            diagnostics: {
              ignoreCodes: [1343],
            },
            astTransformers: {
              before: [
                {
                  path: "ts-jest-mock-import-meta",
                  options: {
                    metaObjectReplacement: { url: "https://www.url.com" },
                  },
                },
              ],
            },
          },
        ],
      },
      testEnvironment: "jsdom",
      moduleNameMapper: {
        "@m2c2kit/(.*)$": "<rootDir>/packages/$1/src",
      },
    },
    {
      displayName: { name: "@m2c2kit/physics", color: "gray" },
      roots: ["<rootDir>/packages/physics"],
      moduleFileExtensions: ["ts", "tsx", "js", "jsx"],
      testMatch: [
        "<rootDir>/packages/physics/src/__tests__/**/*.(spec|test).(ts|tsx|js)",
      ],
      testPathIgnorePatterns: ["build", "TestHelpers.ts"],
      transform: {
        "^.+\\.tsx?$": [
          "ts-jest",
          {
            useESM: true,
            testLocationInResults: false,
            tsconfig: "<rootDir>/packages/physics/src/__tests__/tsconfig.json",
            diagnostics: {
              ignoreCodes: [1343],
            },
            astTransformers: {
              before: [
                {
                  path: "ts-jest-mock-import-meta",
                  options: {
                    metaObjectReplacement: { url: "https://www.url.com" },
                  },
                },
              ],
            },
          },
        ],
      },
      testEnvironment: "jsdom",
      moduleNameMapper: {
        "@m2c2kit/(.*)$": "<rootDir>/packages/$1/src",
      },
    },
    {
      displayName: { name: "@m2c2kit/data-calc", color: "black" },
      roots: ["<rootDir>/packages/data-calc"],
      moduleFileExtensions: ["ts", "tsx", "js", "jsx"],
      testMatch: [
        "<rootDir>/packages/data-calc/src/__tests__/**/*.(spec|test).(ts|tsx|js)",
      ],
      testPathIgnorePatterns: ["build"],
      transform: {
        "^.+\\.tsx?$": [
          "ts-jest",
          {
            useESM: true,
            testLocationInResults: false,
            tsconfig:
              "<rootDir>/packages/data-calc/src/__tests__/tsconfig.json",
          },
        ],
      },
      testEnvironment: "jsdom",
      moduleNameMapper: {
        "@m2c2kit/(.*)$": "<rootDir>/packages/$1/src",
      },
    },
    {
      ...jsWithTsESM, // see https://github.com/kulshekhar/ts-jest/issues/3888#issuecomment-1336490015
      displayName: { name: "@m2c2kit/build-helpers", color: "magenta" },
      roots: ["<rootDir>/packages/build-helpers"],
      moduleFileExtensions: ["ts", "tsx", "js", "jsx"],
      testMatch: [
        "<rootDir>/packages/build-helpers/src/__tests__/**/*.(spec|test).(ts|tsx|js)",
      ],
      transform: {
        "^.+\\.tsx?$": [
          "ts-jest",
          {
            useESM: true,
            testLocationInResults: false,
            tsconfig:
              "<rootDir>/packages/build-helpers/src/__tests__/tsconfig.json",
          },
        ],
      },
    },
    {
      displayName: { name: "@m2c2kit/assessment-color-shapes", color: "blue" },
      roots: ["<rootDir>/packages/assessment-color-shapes"],
      moduleFileExtensions: ["ts", "tsx", "js", "jsx"],
      testMatch: [
        "<rootDir>/packages/assessment-color-shapes/src/__tests__/**/*.(spec|test).(ts|tsx|js)",
      ],
      testPathIgnorePatterns: ["build"],
      transform: {
        "^.+\\.tsx?$": [
          "ts-jest",
          {
            useESM: true,
            testLocationInResults: false,
            tsconfig:
              "<rootDir>/packages/assessment-color-shapes/src/__tests__/tsconfig.json",
            diagnostics: {
              ignoreCodes: [1343],
            },
            astTransformers: {
              before: [
                {
                  path: "ts-jest-mock-import-meta",
                  options: {
                    metaObjectReplacement: { url: "https://www.url.com" },
                  },
                },
              ],
            },
          },
        ],
      },
      testEnvironment: "node",
      moduleNameMapper: {
        "@m2c2kit/(.*)$": "<rootDir>/packages/$1/src",
      },
    },
    {
      displayName: { name: "@m2c2kit/assessment-symbol-search", color: "blue" },
      roots: ["<rootDir>/packages/assessment-symbol-search"],
      moduleFileExtensions: ["ts", "tsx", "js", "jsx"],
      testMatch: [
        "<rootDir>/packages/assessment-symbol-search/src/__tests__/**/*.(spec|test).(ts|tsx|js)",
      ],
      testPathIgnorePatterns: ["build"],
      transform: {
        "^.+\\.tsx?$": [
          "ts-jest",
          {
            useESM: true,
            testLocationInResults: false,
            tsconfig:
              "<rootDir>/packages/assessment-symbol-search/src/__tests__/tsconfig.json",
            diagnostics: {
              ignoreCodes: [1343],
            },
            astTransformers: {
              before: [
                {
                  path: "ts-jest-mock-import-meta",
                  options: {
                    metaObjectReplacement: { url: "https://www.url.com" },
                  },
                },
              ],
            },
          },
        ],
      },
      testEnvironment: "node",
      moduleNameMapper: {
        "@m2c2kit/(.*)$": "<rootDir>/packages/$1/src",
      },
    },
    {
      displayName: { name: "@m2c2kit/assessment-grid-memory", color: "blue" },
      roots: ["<rootDir>/packages/assessment-grid-memory"],
      moduleFileExtensions: ["ts", "tsx", "js", "jsx"],
      testMatch: [
        "<rootDir>/packages/assessment-grid-memory/src/__tests__/**/*.(spec|test).(ts|tsx|js)",
      ],
      testPathIgnorePatterns: ["build"],
      transform: {
        "^.+\\.tsx?$": [
          "ts-jest",
          {
            useESM: true,
            testLocationInResults: false,
            tsconfig:
              "<rootDir>/packages/assessment-grid-memory/src/__tests__/tsconfig.json",
            diagnostics: {
              ignoreCodes: [1343],
            },
            astTransformers: {
              before: [
                {
                  path: "ts-jest-mock-import-meta",
                  options: {
                    metaObjectReplacement: { url: "https://www.url.com" },
                  },
                },
              ],
            },
          },
        ],
      },
      testEnvironment: "node",
      moduleNameMapper: {
        "@m2c2kit/(.*)$": "<rootDir>/packages/$1/src",
      },
    },
    {
      displayName: { name: "@m2c2kit/assessment-color-dots", color: "blue" },
      roots: ["<rootDir>/packages/assessment-color-dots"],
      moduleFileExtensions: ["ts", "tsx", "js", "jsx"],
      testMatch: [
        "<rootDir>/packages/assessment-color-dots/src/__tests__/**/*.(spec|test).(ts|tsx|js)",
      ],
      testPathIgnorePatterns: ["build"],
      transform: {
        "^.+\\.tsx?$": [
          "ts-jest",
          {
            useESM: true,
            testLocationInResults: false,
            tsconfig:
              "<rootDir>/packages/assessment-color-dots/src/__tests__/tsconfig.json",
            diagnostics: {
              ignoreCodes: [1343],
            },
            astTransformers: {
              before: [
                {
                  path: "ts-jest-mock-import-meta",
                  options: {
                    metaObjectReplacement: { url: "https://www.url.com" },
                  },
                },
              ],
            },
          },
        ],
      },
      testEnvironment: "node",
      moduleNameMapper: {
        "@m2c2kit/(.*)$": "<rootDir>/packages/$1/src",
      },
    },
    {
      displayName: { name: "@m2c2kit/db", color: "yellow" },
      roots: ["<rootDir>/packages/db"],
      moduleFileExtensions: ["ts", "tsx", "js", "jsx"],
      testMatch: [
        "<rootDir>/packages/db/src/__tests__/**/*.(spec|test).(ts|tsx|js)",
      ],
      testPathIgnorePatterns: ["build", "TestHelpers.ts"],
      setupFiles: ["fake-indexeddb/auto"],
      transform: {
        "^.+\\.tsx?$": [
          "ts-jest",
          {
            useESM: true,
            testLocationInResults: false,
            tsconfig: "<rootDir>/packages/db/src/__tests__/tsconfig.json",
            diagnostics: {
              ignoreCodes: [1343],
            },
            astTransformers: {
              before: [
                {
                  path: "ts-jest-mock-import-meta",
                  options: {
                    metaObjectReplacement: { url: "https://www.url.com" },
                  },
                },
              ],
            },
          },
        ],
      },
      testEnvironment: "jsdom",
      moduleNameMapper: {
        "@m2c2kit/(.*)$": "<rootDir>/packages/$1/src",
      },
    },
    {
      displayName: { name: "@m2c2kit/upload", color: "green" },
      roots: ["<rootDir>/packages/upload"],
      moduleFileExtensions: ["ts", "tsx", "js", "jsx"],
      testMatch: [
        "<rootDir>/packages/upload/src/__tests__/**/*.(spec|test).(ts|tsx|js)",
      ],
      testPathIgnorePatterns: ["build", "TestHelpers.ts"],
      setupFiles: ["fake-indexeddb/auto"],
      transform: {
        "^.+\\.tsx?$": [
          "ts-jest",
          {
            useESM: true,
            testLocationInResults: false,
            tsconfig: "<rootDir>/packages/upload/src/__tests__/tsconfig.json",
            diagnostics: {
              ignoreCodes: [1343],
            },
            astTransformers: {
              before: [
                {
                  path: "ts-jest-mock-import-meta",
                  options: {
                    metaObjectReplacement: { url: "https://www.url.com" },
                  },
                },
              ],
            },
          },
        ],
      },
      testEnvironment: "jsdom",
      moduleNameMapper: {
        "@m2c2kit/(.*)$": "<rootDir>/packages/$1/src",
      },
    },
  ],
};

export default jestConfig;
