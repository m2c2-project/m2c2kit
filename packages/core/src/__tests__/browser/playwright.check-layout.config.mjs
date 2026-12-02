import { defineConfig } from "@playwright/test";
import browserConfig from "./playwright.config.mjs";

export default defineConfig(browserConfig, {
  // Playwright runs global teardown while its web servers are still available.
  globalTeardown: "./scripts/run-layout-review.mjs",
});
