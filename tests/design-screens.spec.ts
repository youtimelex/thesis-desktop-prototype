import { join } from 'node:path';
import { test, expect } from './acceptance-test.ts';
import { matrix } from '../design-review/matrix.mjs';

for (const { key, route, ready, width, height, theme } of matrix) {
  test(key, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await page.clock.setFixedTime(new Date('2026-12-31T00:30:00+03:00'));
    await page.addInitScript(settings => {
      localStorage.setItem('thesis-vini-home-appearance-v1', JSON.stringify(settings));
    }, { theme, language: 'ru', colorway: 'orange', presetBrandMain: false });
    await page.goto('/?preview=1#/' + route);
    await expect(page.locator(ready).first()).toBeVisible();
    await page.mouse.move(0, 0);
    // Let font-dependent grid tracks and the selected theme reach the compositor.
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    });
    await page.screenshot({
      path: join(process.env.DESIGN_SHOTS!, key + '.png'),
      animations: 'disabled', caret: 'hide', scale: 'css',
    });
  });
}
