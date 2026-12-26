// The main tasks in the three browser engines: Chromium, Firefox and WebKit, which is Safari's
// (npm run test:browser:engines; owner, 26 Dec 2026). The browser suite's own settings and server.
// Once on a computer: npx playwright install firefox webkit
const base = require('./playwright.config.cjs');

module.exports = {
  ...base,
  testMatch: 'cross-browser.spec.cjs',
  workers: 1,
  projects: ['chromium', 'firefox', 'webkit'].map((browserName) => ({ name: browserName, use: { ...base.use, browserName } })),
};
