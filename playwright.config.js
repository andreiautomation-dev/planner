// Automatic tests: npm install, then npm test (see tests/README.md)
const { defineConfig } = require("@playwright/test");
module.exports = defineConfig({
  testDir: "tests",
  timeout: 30000,
  retries: 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    viewport: { width: 360, height: 760 },
    locale: "ru-RU",
    trace: "off",
    // a machine with Chromium already installed can point to it here
    launchOptions: process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {},
  },
});
