import type { Locator } from '@playwright/test';
import { test, expect } from './acceptance-test.ts';

async function contrast(element: Locator, selection = false) {
  return element.evaluate(async (node, selected) => {
    await Promise.all(node.getAnimations().filter(a => a instanceof CSSTransition).map(a => a.finished.catch(() => {})));
    const style = getComputedStyle(node, selected ? '::selection' : null);
    function luminance(rgb: string) {
      // Fail on a new transparent pair instead of treating it as opaque.
      const channels = rgb.startsWith('rgb(') ? rgb.slice(4, -1).split(',').map(n => Number(n) / 255)
        : rgb.startsWith('color(srgb ') ? rgb.slice(11, -1).split(' ').map(Number) : [];
      if (channels.length !== 3 || channels.some(c => !Number.isFinite(c))) throw Error('Expected an opaque color, got ' + rgb);
      const [r, g, b] = channels
        .map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
      return .2126 * r + .7152 * g + .0722 * b;
    }
    const a = luminance(style.backgroundColor), b = luminance(style.color);
    return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
  }, selection);
}

for (const theme of ['light', 'dark']) {
  for (const [colorway, tinted] of [['orange', false], ['orange', true], ['custom', false], ['custom', true]] as const) {
    test(`VINi · selected text, primary action and empty workspace / ${theme} ${colorway} Main=${tinted}`, async ({ page }) => {
      await page.addInitScript(settings => {
        localStorage.setItem('thesis-vini-home-appearance-v1', JSON.stringify(settings));
      }, { theme, language: 'ru', colorway, presetBrandMain: tinted, customBrandMain: tinted, customBrandColor: '#5B51E6' });
      await page.goto('/?preview=1#/records');
      const row = page.locator('.record-row').first();
      await expect(row).toBeVisible();
      expect(await contrast(row, true)).toBeGreaterThanOrEqual(4.5);
      await page.goto('/?preview=1#/spaces');
      await page.getByRole('button', { name: 'Создать пространство', exact: true }).click();
      const form = page.getByRole('dialog', { name: 'Новое пространство' });
      await form.getByRole('textbox', { name: 'Название пространства' }).fill('Контроль цвета');
      const submit = form.getByRole('button', { name: 'Создать пространство' });
      await expect(submit).toBeEnabled();
      expect(await contrast(submit)).toBeGreaterThanOrEqual(4.5);
      await submit.hover();
      expect(await contrast(submit)).toBeGreaterThanOrEqual(4.5);
      await page.mouse.down();
      expect(await contrast(submit)).toBeGreaterThanOrEqual(4.5);
      await page.mouse.up();
      await expect(page.getByRole('heading', { name: 'Контроль цвета' })).toBeVisible();
      const emptySearch = page.getByRole('searchbox');
      await expect(emptySearch).toBeDisabled();
      await expect(emptySearch).not.toHaveAttribute('aria-keyshortcuts');
      await expect(emptySearch).toHaveCSS('opacity', '1');
      await expect(page.getByRole('button', { name: 'Фильтры', exact: true })).toHaveCSS('opacity', '1');
    });
  }
}

test('accessible names follow the visible content and keep the source and duration', async ({ page }) => {
  await page.goto('/?preview=1#/home');
  await expect(page.locator('.atlas-brand').first()).toHaveAccessibleName(/Vinteo Тезис .* На главную/);
  await expect(page.locator('.home-preparation button').first()).toHaveAccessibleName(/К встрече .*решения .*открытых вопроса/);
  await expect(page.locator('.home-task-error').first()).toHaveAccessibleName(/Планирование пилота Не удалось создать резюме · Пилот с заказчиком/);
  await page.goto('/?preview=1#/records');
  await expect(page.getByTestId('record-row-contractor-meeting').locator('.record-row-open'))
    .toHaveAccessibleName(/Встреча с подрядчиком Распознаём речь · 64% Пилот с заказчиком .*1 ч 12 мин .*Файл,/);
});

test('library and transcript shortcuts are described on their inputs', async ({ page }) => {
  await page.goto('/?preview=1#/records');
  const library = page.getByRole('searchbox', { name: 'Поиск: Все записи' });
  await expect(library).toHaveAccessibleDescription(/Сочетание клавиш (Command|Control) \+ K/);
  await expect(library).toHaveAttribute('aria-keyshortcuts', /^(Meta|Control)\+K$/);
  await expect(page.locator('kbd[aria-label]')).toHaveCount(0);
  await page.goto('/?preview=1#/records/project-committee/transcript');
  const find = page.getByRole('textbox', { name: 'Поиск в транскрипции' });
  await expect(find).toHaveAccessibleDescription(/Сочетание клавиш (Command|Control) \+ F/);
  await expect(find).toHaveAttribute('aria-keyshortcuts', /^(Meta|Control)\+F$/);
  await expect(page.locator('kbd[aria-label]')).toHaveCount(0);
  await page.keyboard.press('Control+f');
  await expect(find).toBeFocused();
});

for (const width of [900, 1280]) {
  test('pinned workspace can be renamed and dialog restores focus at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.goto('/?preview=1#/spaces');
    const name = 'Проектный комитет';
    const action = { name: 'Действия пространства: ' + name, exact: true };
    await page.getByRole('table', { name: 'Пространства' }).getByRole('button', action).click();
    await page.getByRole('menuitem', { name: 'Закрепить в боковой панели' }).click();
    if (width === 900) await page.getByRole('button', { name: 'Переключить навигацию' }).click();
    const nav = page.getByRole('navigation', { name: 'Пространства', exact: true });
    const trigger = nav.getByRole('button', action);
    const field = page.getByRole('textbox', { name: 'Название пространства' });
    await nav.getByRole('button', { name: 'Пространство: ' + name, exact: true }).hover();
    await trigger.click();
    await page.getByRole('menuitem', { name: 'Редактировать' }).click();
    await field.click();
    await field.press('Escape');
    await expect(trigger).toBeFocused();
    await trigger.press('Enter');
    await page.getByRole('menuitem', { name: 'Редактировать' }).press('Enter');
    await field.click();
    await field.fill('Комитет по планированию');
    await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await expect(nav.getByRole('button', { name: 'Действия пространства: Комитет по планированию' })).toBeFocused();
  });
}

test('an offline demo brief keeps citations without a preparation request', async ({ page }) => {
  const calls: string[] = [];
  page.on('request', request => {
    if (request.url().endsWith('/preparation')) calls.push(request.url());
  });
  await page.goto('/?preview=1#/home');
  const card = page.getByRole('region', { name: 'К встрече «Проектный комитет»' });
  await expect(card.getByRole('status')).toContainText('3 решения · 3 открытых вопроса');
  await card.getByRole('button', { name: /К встрече/ }).click();
  const sources = card.getByRole('button', { name: /^Источник для/ });
  await expect(sources).toHaveCount(6);
  await sources.first().click();
  await expect(page).toHaveURL(/records\/project-committee\/summary/);
  expect(calls).toEqual([]);
});

test('demo import never claims speech analysis or offers playback of a missing file', async ({ page }) => {
  const posts: string[] = [];
  page.on('request', request => { if (request.method() === 'POST') posts.push(request.url()); });
  await page.goto('/?preview=1#/records');
  await page.getByRole('button', { name: 'Добавить', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Загрузить файл', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Загрузить запись' });
  await expect(dialog).toHaveAccessibleDescription(/Демонстрация импорта/);
  await dialog.getByLabel('Аудио- или видеофайл').setInputFiles({
    name: 'Контроль импорта.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('test'),
  });
  await dialog.getByRole('button', { name: 'Создать демо-карточку' }).click();
  const row = page.locator('.record-row').filter({ hasText: 'Контроль импорта' });
  await expect(row).toContainText('Демо · только сведения о файле');
  await row.getByText('Контроль импорта', { exact: true }).first().click();
  await expect(page.getByText('Демонстрация импорта', { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/Сам файл не сохранён и не отправлен/).first()).toBeVisible();
  await expect(page.locator('.record-page').getByText('Речь не обнаружена')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Воспроизвести запись' })).toHaveCount(0);
  expect(posts).toEqual([]);
});

