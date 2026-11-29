import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  testMatch: 'assistant-api.spec.ts',
  outputDir: '/tmp/thesis-assistant-api-playwright-results',
  reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:4192', viewport: { width: 1280, height: 850 }, reducedMotion: 'reduce' },
});
