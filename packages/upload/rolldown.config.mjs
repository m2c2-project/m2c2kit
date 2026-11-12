import { dts } from "rolldown-plugin-dts";
import { defineConfig } from "rolldown";
import { insertVersionString } from "@m2c2kit/build-helpers";
import path from "node:path";
import fs from "node:fs";

export default defineConfig([
  {
    input: "./src/index.ts",
    transform: {
      target: "es2017",
      define: {
        "import.meta.resolve": '"__IMPORT_META_RESOLVE__"',
      },
    },
    external: ["@m2c2kit/core", "@m2c2kit/db"],
    platform: "browser",
    output: [
      { file: "./dist/index.js", format: "es", sourcemap: true },
      {
        file: "./dist/index.min.js",
        format: "es",
        minify: true,
      },
    ],
    plugins: [insertVersionString()],
  },
  {
    input: "./src/uploaderWorker.ts",
    // @m2c2kit/upload depends on @m2c2kit/db, which depends on @m2c2kit/core.
    // @m2c2kit/core uses import.meta.resolve, which is not supported in IIFEs.
    // However, that code is not used (it is tree-shaken out) in the
    // uploaderWorker. But rolldown will not allow this code to be bundled unless
    // we replace the import.meta.resolve call. Thus, we remove this with a
    // transform. We can check the bundle to ensure that the string
    // "__IMPORT_META_RESOLVE__" is not present, which would indicate that the
    // import.meta.resolve call was not removed by tree-shaking.
    transform: {
      target: "es2017",
      define: {
        "import.meta.resolve": '"__IMPORT_META_RESOLVE__"',
      },
    },
    platform: "browser",
    output: [
      // We use IIFE format for the worker because module web workers were not
      // universally supported by browsers in ES2017 (our target).
      { file: "./dist/uploaderWorker.js", format: "iife", sourcemap: true },
      { file: "./dist/uploaderWorker.min.js", format: "iife", minify: true },
    ],
    plugins: [
      insertVersionString(),
      {
        name: "verify-no-import-meta-resolve",
        writeBundle(options) {
          const filePath = path.resolve(options.file);
          const bundleContent = fs.readFileSync(filePath, "utf-8");

          if (bundleContent.includes("__IMPORT_META_RESOLVE__")) {
            throw new Error(
              `Build failed: "__IMPORT_META_RESOLVE__" was found in ${options.file}. Tree-shaking did not remove it.`,
            );
          }
        },
      },
    ],
  },
  // Declaration bundling
  {
    input: "./build/index.d.ts",
    // Keep package and dependency types external so they are imported rather than inlined
    // Was not needed in rollup-plugin-dts but is for rolldown-plugin-dts
    external: ["@m2c2kit/core", "@m2c2kit/db", "dexie"],
    output: [{ file: "dist/index.d.ts", format: "es" }],
    plugins: [dts()],
  },
]);
