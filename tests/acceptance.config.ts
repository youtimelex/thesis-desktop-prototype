import { existsSync } from 'node:fs';
import { chromium, defineConfig } from '@playwright/test';

// Only the current desktop suites, against the existing local server.
export default defineConfig({
  testDir: '.',
  outputDir: '../test-results/acceptance',
  reporter: 'list',
  // Run the desktop, login and audio suites sequentially. In parallel,
  // local Chrome can leave both desktop workers waiting during teardown.
  workers: 1,
  timeout: 60_000,
  use: {
    baseURL: 'http://127.0.0.1:4192',
    channel: existsSync(chromium.executablePath()) ? 'chromium' : 'chrome',
    launchOptions: { args: ['--use-fake-device-for-media-stream'] },
    permissions: [],
    serviceWorkers: 'block',
    contextOptions: { reducedMotion: 'reduce' },
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'desktop',
      testMatch: [
        'focus-navigation.spec.ts',
        'adaptive-window.spec.ts',
        'assistant-source-lock.spec.ts',
        'sidebar-counts.spec.ts',
        'import-validation.spec.ts',
        'workspace-accessibility.spec.ts',
        'empty-focus.spec.ts',
        'menu-radio.spec.ts',
        'release-acceptance.spec.ts',
      ],
      use: { viewport: { width: 1280, height: 850 } },
    },
    { name: 'login', testMatch: 'login-vini.spec.ts' },
    {
      name: 'recorder',
      testMatch: 'recorder-audio.spec.ts',
      use: { viewport: { width: 1440, height: 900 }, trace: 'retain-on-failure' },
    },
  ],
});
