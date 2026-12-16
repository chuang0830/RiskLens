import { defineConfig } from "@playwright/test";
export default defineConfig({
  testMatch: "**/mobile.spec.js",
  use: { channel: process.env.CI ? undefined : "chrome" },
  webServer: {
    command: "npm run dev -- --host 127.0.0.1 --port 5186 --strictPort",
    url: "http://127.0.0.1:5186",
    reuseExistingServer: !process.env.CI,
  },
});
