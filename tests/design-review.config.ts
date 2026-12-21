import { defineConfig } from '@playwright/test';
import acceptance from './acceptance.config.ts';
import chat from './chat-review.config.ts';

// Same built, isolated Vite preview as chat review. Never use a developer's open tab/server.
const preview = chat.webServer!;
export default defineConfig({
  ...acceptance,
  webServer: { ...preview, cwd: process.env.DESIGN_BUILD || process.cwd() },
  use: { ...acceptance.use, baseURL: preview.url, timezoneId: 'Europe/Moscow', locale: 'ru-RU' },
  projects: [
    { name: 'captures', testMatch: 'design-screens.spec.ts' },
    acceptance.projects!.find(project => project.name === 'desktop')!,
  ],
});
