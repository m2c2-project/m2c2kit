// Runs the layout gallery and the real Symbol Search runner with the same
// workspace build prepared by npm's prebrowser-test script.
import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";
import { galleryUrl, symbolSearchPort } from "./browser-servers.mjs";

const core = resolve(import.meta.dirname, "../../..");

export default defineConfig({
  testDir: "./specs",
  outputDir: resolve(core, "build/layout-test-results"),
  reporter: "line",
  workers: 4,
  use: {
    baseURL: galleryUrl,
    viewport: { width: 1000, height: 1000 },
    deviceScaleFactor: 1,
    launchOptions: { args: ["--enable-unsafe-swiftshader"] },
  },
  webServer: [
    {
      name: "Layout gallery",
      cwd: core,
      command:
        "rolldown -c src/__tests__/browser/rolldown.config.mjs --environment SERVE:true",
      url: galleryUrl,
      timeout: 120000,
    },
    {
      name: "Symbol Search",
      cwd: resolve(core, "../assessment-symbol-search"),
      command: "npm run serve",
      env: { PORT: String(symbolSearchPort), OPEN: "false" },
      // The watch server can respond from a previous build while Rolldown
      // is still writing the new runner. Wait for the bundle to complete.
      wait: { stdout: /Rebuilt .* in / },
      timeout: 120000,
    },
  ],
});
