import { test as base, type BrowserContext } from './acceptance-test.ts';

export const assistantPreviewOrigin = 'http://127.0.0.1:4192';
export const assistantBuiltPreview = 'http://127.0.0.1:4521';
export const useAssistantBuiltPreview = process.env.THESIS_ASSISTANT_CHAT_BUILD === '1';

export function builtPreviewUrl(url: string) {
  const { pathname, search } = new URL(url);
  return new URL(pathname + search, useAssistantBuiltPreview ? assistantBuiltPreview : assistantPreviewOrigin).href;
}

export async function routeBuiltPreview(context: BrowserContext) {
  if (!useAssistantBuiltPreview) return;
  // Keep the Thesis origin and serve the freshly built files from the isolated preview.
  await context.route(assistantPreviewOrigin + '/**', async route => {
    const response = await route.fetch({ url: builtPreviewUrl(route.request().url()) });
    await route.fulfill({ response });
  });
}

export const test = base.extend({
  context: async ({ context }, use) => {
    await routeBuiltPreview(context);
    try {
      await use(context);
    } finally {
      if (useAssistantBuiltPreview) await context.unrouteAll({ behavior: 'wait' });
    }
  },
});
export { expect } from '@playwright/test';
