// Bundle the gallery against the current workspace builds and serve its local
// fonts, image, and versioned CanvasKit WASM under the usual Game asset paths.
import { createHash } from "node:crypto";
import { copyFile, cp, mkdir, readdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { defineConfig } from "rolldown";
import serve from "rollup-plugin-serve";
import { galleryPort, galleryUrl } from "./browser-servers.mjs";

const browser = import.meta.dirname;
const core = resolve(browser, "../../..");
const gallery = join(browser, "gallery");
const output = join(core, "build/layout-gallery");
const gameAssets = join(output, "assets/layout-gallery");
const symbolSearchFonts = resolve(
  core,
  "../assessment-symbol-search/assets/fonts",
);
const roboto = resolve(core, "src/__tests__/Roboto-Regular.ttf");
const reference = join(browser, "assets/images/reference.svg");
const require = createRequire(import.meta.url);
const canvasKitVersion = require("canvaskit-wasm/package.json").version;
const wasm = `canvaskit-${canvasKitVersion}.wasm`;
const digest = (value) =>
  createHash("sha256").update(value).digest("hex").slice(0, 12);

let serving = false;
export default defineConfig({
  input: join(gallery, "layout-runner.ts"),
  platform: "browser",
  transform: { target: "es2017" },
  output: { file: join(output, "index.js"), format: "es", sourcemap: true },
  plugins: [
    {
      name: "layout-build-revision",
      async renderChunk(code) {
        const sources = (await readdir(gallery))
          .filter((name) => name.endsWith(".ts"))
          .sort();
        const [coreBundle, fixtureSources] = await Promise.all([
          readFile(join(core, "dist/index.js")),
          Promise.all(sources.map((name) => readFile(join(gallery, name)))),
        ]);
        const revision = `${new Date().toISOString()} | core ${digest(coreBundle)} | fixtures ${digest(Buffer.concat(fixtureSources))}`;
        return {
          code: code.replace(
            /["']__LAYOUT_BUILD_REVISION__["']/,
            JSON.stringify(revision),
          ),
          map: null,
        };
      },
    },
    {
      name: "layout-assets-and-server",
      async writeBundle() {
        await Promise.all([
          mkdir(join(gameAssets, "fonts"), { recursive: true }),
          mkdir(join(gameAssets, "images"), { recursive: true }),
        ]);
        await Promise.all([
          cp(resolve(core, "../session/assets"), output, { recursive: true }),
          copyFile(join(core, "assets", wasm), join(gameAssets, wasm)),
          copyFile(roboto, join(gameAssets, "fonts/Roboto-Regular.ttf")),
          copyFile(roboto, join(gameAssets, "fonts/Deferred-Roboto.ttf")),
          copyFile(
            resolve(core, "src/__tests__/Roboto-Regular-LICENSE.txt"),
            join(gameAssets, "fonts/LICENSE.txt"),
          ),
          copyFile(
            join(
              symbolSearchFonts,
              "noto-sans-japanese/NotoSansJP-Regular.ttf",
            ),
            join(gameAssets, "fonts/NotoSansJP-Regular.ttf"),
          ),
          copyFile(
            join(symbolSearchFonts, "noto-sans-japanese/OFL.txt"),
            join(gameAssets, "fonts/NotoSansJP-OFL.txt"),
          ),
          copyFile(reference, join(gameAssets, "images/reference.svg")),
          copyFile(reference, join(gameAssets, "images/deferred.svg")),
        ]);
        if (process.env.SERVE === "true" && !serving) {
          serving = true;
          // The serve plugin starts listening when created. Create it after
          // the bundle and assets exist so Playwright cannot open stale output.
          serve({
            contentBase: output,
            host: "localhost",
            port: galleryPort,
            onListening: () => console.log(`Layout gallery at ${galleryUrl}`),
          });
        }
      },
    },
  ],
});
