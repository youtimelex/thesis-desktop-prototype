import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { matrix } from './matrix.mjs';

// Compare original pixels, then compress a copy for offline review. No image library
// or remote image hosting. The blank page has no PR scripts or app state.
export async function compareImages(directory, baseline = 'before') {
  const browser = await chromium.launch({ channel: existsSync(chromium.executablePath()) ? 'chromium' : 'chrome' });
  try {
    const page = await browser.newPage();
    const pairs = [];
    for (const spec of matrix) {
      const paths = [baseline, 'after'].map(side => join(directory, side, spec.key + '.png'));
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
        // Count on the originals. Group neighbouring pixels only for the overlay.
        const tile = 8;
        const cols = Math.ceil(width / tile);
        const rows = Math.ceil(height / tile);
        const hits = new Uint8Array(cols * rows);
        let changed = 0;
        for (let i = 0; i < before.data.length; i += 4) {
          if (Math.abs(before.data[i] - after.data[i]) > 16 ||
              Math.abs(before.data[i+1] - after.data[i+1]) > 16 ||
              Math.abs(before.data[i+2] - after.data[i+2]) > 16) {
            changed++;
            const pixel = i / 4;
            const x = pixel % width, y = Math.floor(pixel / width);
            hits[Math.floor(y * rows / height) * cols + Math.floor(x * cols / width)]++;
          }
        }
        let mask;
        if (changed) {
          const overlay = document.createElement('canvas');
          overlay.width = cols;
          overlay.height = rows;
          const ctx = overlay.getContext('2d');
          ctx.fillStyle = '#ff2789';
          // Make isolated edits visible even when the preview shrinks a 1920px shot.
          const sparse = hits.filter(Boolean).length <= 8;
          for (let i = 0; i < hits.length; i++) {
            if (!hits[i]) continue;
            const x = i % cols, y = Math.floor(i / cols);
            if (sparse) {
              ctx.globalAlpha = 0.4;
              ctx.fillRect(x - 1, y - 1, 3, 3);
            }
            ctx.globalAlpha = sparse || hits[i] > tile ? 1 : 0.55;
            ctx.fillRect(x, y, 1, 1);
          }
          mask = overlay.toDataURL('image/png');
        }
        const preview = image => image.canvas.toDataURL('image/webp', 0.84);
        return { changed, mask, before: preview(before), after: preview(after) };
      }, { urls: paths.map(path => 'data:image/png;base64,' + readFileSync(path).toString('base64')),
        width: spec.width, height: spec.height });
      pairs.push({ ...spec, ...result });
    }
    return pairs;
  } finally { await browser.close(); }
}
