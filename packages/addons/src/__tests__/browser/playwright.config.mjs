import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";

const addons = resolve(import.meta.dirname, "../../..");
const port = Number(process.env.BUTTON_TEST_PORT ?? 3104);
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: ".",
  testMatch: "button.spec.mjs",
  outputDir: resolve(addons, "build/button-test-results"),
  reporter: "list",
  use: {
    browserName: "chromium",
    baseURL,
    viewport: { width: 320, height: 320 },
    deviceScaleFactor: 1,
    launchOptions: { args: ["--enable-unsafe-swiftshader"] },
  },
  webServer: {
    cwd: addons,
    command: `node src/__tests__/browser/serve-fixture.mjs ${port}`,
    url: baseURL,
  },
});
