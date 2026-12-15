import { existsSync } from 'node:fs';
import { chromium, defineConfig } from '@playwright/test';

process.env.THESIS_ASSISTANT_CHAT_BUILD = '1';

export default defineConfig({
  testDir: '.',
  testMatch: ['chat-review.spec.ts', 'assistant-api.spec.ts', 'assistant-source-lock.spec.ts'],
  outputDir: '../test-results-assistant-chat',
  reporter: 'list',
  timeout: 40_000,
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:4192',
    channel: existsSync(chromium.executablePath()) ? 'chromium' : 'chrome',
    viewport: { width: 1280, height: 850 },
    reducedMotion: 'reduce',
  },
  webServer: {
    command: 'npm run preview -- --port 4521',
    url: 'http://127.0.0.1:4521',
    reuseExistingServer: false,
  },
});
