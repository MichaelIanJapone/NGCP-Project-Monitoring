import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  use: {
    baseURL: "http://localhost:5173",
    channel: process.env.BROWSER_CHANNEL || "chromium",
    viewport: { width: 1600, height: 1080 },
  },
});
