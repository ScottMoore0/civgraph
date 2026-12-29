// Browser tests for the rebuilt catalogue, against the local test site (tools/dev-site/), which
// switches the rebuilt catalogue on. npx playwright test --config tests/catalogue/playwright.config.cjs
const { defineConfig } = require('@playwright/test');

// Port 4177: the data.civgraph.net CORS rules allow it (and 5050), not 8790. On 8790 every tile
// failed, which passed only while a layer whose data never arrived still read as loaded.
module.exports = defineConfig({
  testDir: '.',
  // Refuses to run against a map app bundle older than its sources.
  globalSetup: require('node:path').join(__dirname, '..', '..', 'scripts', 'check', 'browser', 'fresh-bundle.mjs'),
  testMatch: /.*\.spec\.cjs$/,
  timeout: 60000,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4177',
    browserName: 'chromium',
    headless: true,
    viewport: { width: 1280, height: 860 },
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'node tools/dev-site/server.mjs --port 4177 --catalogue next',
    url: 'http://127.0.0.1:4177/maps/',
    // Never silently reuse a server already on the port: one started from another checkout or
    // worktree serves that checkout's bundle, and the specs pass or fail against its code (28 Nov
    // 2026: ten W19 tests failed on main against a worktree's party-strip build left on 4177). A
    // busy port now fails the run; set PW_REUSE_SERVER=1 to reuse a server you started here.
    reuseExistingServer: process.env.PW_REUSE_SERVER === '1',
    timeout: 30000,
    cwd: require('node:path').join(__dirname, '..', '..'),
  },
});
