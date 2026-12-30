import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/browser",
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:4177",
    viewport: { width: 1280, height: 900 },
  },
  webServer: {
    command: "npm start",
    url: "http://127.0.0.1:4177",
    reuseExistingServer: true,
    timeout: 120000,
  },
});
