import { test as base } from '@playwright/test';

// Individual page routes win over these guards. All other calls stay offline,
// even if the development server has a working provider key.
const isApi = (url: URL) => url.pathname.startsWith('/api/') || url.hostname === 'api.openai.com';

export const test = base.extend({
  context: async ({ context }, use) => {
    await context.route(isApi, route => route.request().url().endsWith('/status')
      ? route.fulfill({ json: { live: false, configured: false } })
      : route.fulfill({ status: 503, json: { error: 'Вне тестового сценария' } }));
    await context.routeWebSocket(isApi, socket => socket.close());
    await use(context);
  },
});

export { expect, type BrowserContext, type Page, type WebSocketRoute } from '@playwright/test';
