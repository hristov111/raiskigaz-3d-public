import { defineConfig } from '@playwright/test';

import fs from 'node:fs';

// First browser that exists: explicit override, the VPS build, then a local Chrome.
const chromiumPath = [process.env.CHROMIUM_PATH, '/home/hermes/.hermes/tools/chromium-1254/chrome-linux64/chrome', '/usr/bin/google-chrome']
  .find((candidate) => candidate && fs.existsSync(candidate));
const bravePath = [process.env.BRAVE_PATH, '/usr/bin/brave-browser', '/opt/brave.com/brave/brave-browser'].find((candidate) => candidate && fs.existsSync(candidate));
const extra = (process.env.BROWSERS ?? '').split(',').map((b) => b.trim()).filter(Boolean);
const baseURL = process.env.PREVIEW_URL || 'http://127.0.0.1:8062/raiskigaz-3d/';
const chromiumArgs = ['--no-sandbox', '--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=gl'];


export default defineConfig({
  testDir: './tests',
  // the box has 2 GB: one worker locally, two in CI, and a timeout that survives a slow 3D frame
  timeout: 45_000,
  expect: { timeout: 8_000 },
  fullyParallel: false,
  retries: 1,
  workers: process.env.CI ? 2 : 1,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'tests/report' }]],
  use: {
    baseURL,
    viewport: { width: 1440, height: 900 },
    // traces are heavy to write and this box has 2 GB: keep them for CI only
    trace: process.env.CI ? 'retain-on-failure' : 'off',
    screenshot: 'only-on-failure',
    video: 'off'
  },
  projects: [
    {
      name: 'chromium',
      use: {
        browserName: 'chromium',
        launchOptions: { ...(chromiumPath ? { executablePath: chromiumPath } : {}), args: chromiumArgs }
      }
    },
    // Other browsers, on request: BROWSERS=brave,firefox,webkit (FIREFOX=1 still adds Firefox).
    // Brave is the installed one; Firefox and WebKit (Safari's engine) are Playwright's own builds.
    ...(extra.includes('brave') && bravePath
      ? [{ name: 'brave', use: { browserName: 'chromium' as const, launchOptions: { executablePath: bravePath, args: chromiumArgs } } }]
      : []),
    ...(extra.includes('firefox') || process.env.FIREFOX === '1' ? [{ name: 'firefox', use: { browserName: 'firefox' as const } }] : []),
    ...(extra.includes('webkit') ? [{ name: 'webkit', use: { browserName: 'webkit' as const } }] : [])
  ]
});
