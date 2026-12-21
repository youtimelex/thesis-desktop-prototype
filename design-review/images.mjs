import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { matrix } from './matrix.mjs';

// Compare original pixels, then compress a copy for offline review. No image library
// or remote image hosting. The blank page has no PR scripts or app state.
export async function compareImages(directory) {
  const browser = await chromium.launch({ channel: existsSync(chromium.executablePath()) ? 'chromium' : 'chrome' });
  try {
    const page = await browser.newPage();
    const pairs = [];
    for (const spec of matrix) {
      const paths = ['before', 'after'].map(side => join(directory, side, spec.key + '.png'));
      if (!paths.every(path => existsSync(path))) {
        pairs.push({ ...spec, missing: true });
        continue;
      }
      const result = await page.evaluate(async ({ urls, width, height }) => {
        const [before, after] = await Promise.all(urls.map(async url => {
          const image = new Image();
          image.src = url;
          await image.decode();
          if (width !== image.naturalWidth || height !== image.naturalHeight) throw Error('Размер снимка отличается от ожидаемого');
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(image, 0, 0);
          return { canvas, data: ctx.getImageData(0, 0, width, height).data };
        }));
        let changed = 0;
        for (let i = 0; i < before.data.length; i += 4) {
          if (Math.abs(before.data[i] - after.data[i]) > 16 ||
              Math.abs(before.data[i+1] - after.data[i+1]) > 16 ||
              Math.abs(before.data[i+2] - after.data[i+2]) > 16) changed++;
        }
        return { changed, before: before.canvas.toDataURL('image/webp', 0.9),
          after: after.canvas.toDataURL('image/webp', 0.9) };
      }, { urls: paths.map(path => 'data:image/png;base64,' + readFileSync(path).toString('base64')),
        width: spec.width, height: spec.height });
      pairs.push({ ...spec, ...result });
    }
    return pairs;
  } finally { await browser.close(); }
}
