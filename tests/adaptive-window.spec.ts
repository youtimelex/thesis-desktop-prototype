import { test, expect } from './acceptance-test.ts';

test('Главная · три дня в ряд на широком экране и списком в узком окне', async ({ page }) => {
  await page.goto('/?preview=1#/home');
  const schedule = page.getByRole('list', { name: 'Демонстрационное расписание' });
  const days = schedule.getByRole('listitem');
  await expect(days).toHaveCount(3);
  await page.evaluate(() => document.fonts.ready);
  for (const width of [1920, 1024, 740, 440]) {
    await page.setViewportSize({ width, height: 800 });
    await expect.poll(() => days.evaluateAll(items => {
      const positions = items.map(day => day.getBoundingClientRect());
      return {
        rows: new Set(positions.map(box => box.top)).size,
        columns: new Set(positions.map(box => box.left)).size,
        overflow: items.some(day => day.scrollWidth > day.clientWidth),
      };
    })).toEqual(width >= 1024
      ? { rows: 1, columns: 3, overflow: false }
      : { rows: 3, columns: 1, overflow: false });
  }
});

test('wide pages share a centered column independent of the sidebar', async ({ page }) => {
  const maxWidth = 1120;
  const column = page.locator('.workspace-main');
  const checkGeometry = async () => {
    await expect.poll(() => column.evaluate((el, limit) => {
      const area = el.parentElement!.getBoundingClientRect();
      const content = el.getBoundingClientRect();
      return {
        width: Math.round(content.width - Math.min(area.width, limit)),
        offset: Math.round((content.left - area.left) - (area.right - content.right)),
        overflow: el.scrollWidth - el.clientWidth,
      };
    }, maxWidth)).toEqual({ width: 0, offset: 0, overflow: 0 });
  };
  await page.setViewportSize({ width: 2560, height: 1440 });
  await page.goto('/?preview=1#/home');
  await expect(page.locator('.home-workspace')).toHaveCSS('width', `${maxWidth}px`);
  await expect(page.locator('.mac-window')).toHaveCSS('height', '1384px');
  await checkGeometry();
  await page.setViewportSize({ width: 1366, height: 850 });
  await expect.poll(() => column.evaluate(el => el.clientWidth)).toBeLessThan(maxWidth);
  await checkGeometry();
  await page.getByRole('button', { name: 'Переключить навигацию' }).click();
  await expect(column).toHaveCSS('width', `${maxWidth}px`);
  await checkGeometry();
  await page.setViewportSize({ width: 1920, height: 1080 });
  for (const [route, selector] of [['records', '.library-page'], ['spaces', '.spaces-page'], ['records/team-sync/summary?area=project', '.detail-pane']]) {
    await page.goto('/?preview=1#/' + route);
    await expect(page.locator(selector).first()).toHaveCSS('width', `${maxWidth}px`);
    await checkGeometry();
  }
  const transport = page.locator('.player-dock .player-transport');
  await expect(transport).toBeVisible();
  const left = (await column.boundingBox())!.x;
  expect((await transport.boundingBox())!.x - left).toBeCloseTo(20, 0);
  await page.setViewportSize({ width: 740, height: 850 });
  await checkGeometry();
});

// Separate browser contexts and preview mode keep the user's stored data untouched.
test('the record player spans the workspace at desktop and compact widths', async ({ page }) => {
  await page.setViewportSize({ width: 1344, height: 955 });
  await page.goto('/?preview=1#/records/team-sync/transcript?area=project');
  const dock = page.getByTestId('player-dock');
  await expect(dock).toBeVisible();

  for (const width of [1344, 740]) {
    await page.setViewportSize({ width, height: 955 });
    await expect.poll(() => dock.evaluate(el => {
      const workspace = el.closest('main')!.getBoundingClientRect();
      const player = el.getBoundingClientRect();
      return {
        left: Math.round(player.left - workspace.left),
        right: Math.round(workspace.right - player.right),
        bottom: Math.round(workspace.bottom - player.bottom),
      };
    })).toEqual({ left: 0, right: 0, bottom: 0 });
  }
});

test('record assistant suggestions adapt to the available content width', async ({ page }) => {
  await page.goto('/?preview=1#/spaces/pilot');
  await page.getByTestId('record-row-customer-interview').locator('.record-row-open').click();
  await page.getByRole('tab', { name: /^Ассистент:/ }).click();
  const list = page.locator('.assistant-layout--record .suggested-questions');
  const properties = page.getByRole('button', { name: 'Свойства записи', exact: true });
  const records = page.getByRole('button', { name: 'Записи', exact: true });

  // The same window can be wide or narrow for its content depending on panels.
  if (await properties.getAttribute('aria-pressed') === 'true') await properties.click();
  await expect.poll(() => list.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  const cards = list.getByRole('button');
  await expect(cards).toHaveCount(3);
  const widePositions = await cards.evaluateAll(elements => elements.map(el => el.getBoundingClientRect().top));
  expect(Math.max(...widePositions) - Math.min(...widePositions)).toBeLessThan(2);
  await properties.click();
  await records.click();
  await expect(page.getByRole('complementary', { name: 'Записи текущего списка' })).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Свойства записи' })).toBeVisible();
  await expect.poll(() => cards.evaluateAll(elements => {
    const positions = elements.map(el => el.getBoundingClientRect());
    return positions.length === 3 && positions[0].bottom <= positions[1].top && positions[1].bottom <= positions[2].top
      && Math.max(...positions.map(rect => rect.left)) - Math.min(...positions.map(rect => rect.left)) < 2;
  })).toBe(true);
  await expect.poll(() => list.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await list.getByRole('button', { name: 'Следующие шаги' }).click();
  await expect(page.getByRole('textbox', { name: 'Вопрос Ассистенту' })).toHaveValue('Какие следующие шаги обсудили?');
  const composer = page.locator('.assistant-layout--record .assistant-composer');
  await expect.poll(() => composer.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await composer.getByRole('button', { name: /^Источники ответа:/ }).click();
  const picker = page.getByRole('dialog', { name: 'Источники ответа' });
  await expect(picker.getByRole('list', { name: 'Выбранные источники' }).getByRole('listitem')).toHaveCount(1);
  await expect(picker.getByRole('checkbox')).toHaveCount(0);
  await picker.getByRole('button', { name: 'Готово' }).click();
  const question = composer.getByRole('textbox', { name: 'Вопрос Ассистенту' });
  const submit = composer.getByRole('button', { name: 'Отправить вопрос' });
  await submit.click();
  await expect(submit).toHaveCount(0);
  await expect(composer.getByRole('button', { name: 'Остановить ответ' })).toBeVisible();
  await question.fill('Следующий вопрос по записи');
  await expect(submit).toBeEnabled();
  await expect(question).toHaveValue('Следующий вопрос по записи');
});

for (const theme of ['dark', 'light'] as const) {
  test(`compact navigation stays inside the window and restores focus: ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width: 1093, height: 878 });
    // This test's fresh Playwright context is separate from the user's browser.
    await page.addInitScript(value => localStorage.setItem('thesis-vini-home-appearance-v1', JSON.stringify({ theme: value, colorway: 'blue' })), theme);
    await page.goto('/?preview=1#/spaces/pilot');
    const trigger = page.getByRole('button', { name: 'Переключить навигацию' });
    const dialog = page.getByRole('dialog', { name: 'Навигация' });
    const shell = page.locator('.desktop-app');
    await trigger.click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('navigation', { name: 'Основная навигация' })).toBeVisible();
    // VINi opens the Sheet from outside the viewport. Wait for its opening
    // movement before checking the resting geometry.
    await expect.poll(async () => {
      const [windowBox, panelBox] = await Promise.all([shell.boundingBox(), dialog.boundingBox()]);
      return windowBox && panelBox ? panelBox.x - windowBox.x : -Infinity;
    }).toBeGreaterThanOrEqual(-1);
    const [windowBox, panelBox] = await Promise.all([shell.boundingBox(), dialog.boundingBox()]);
    expect(windowBox && panelBox).toBeTruthy();
    expect(panelBox!.x).toBeGreaterThanOrEqual(windowBox!.x - 1);
    expect(panelBox!.y).toBeGreaterThanOrEqual(windowBox!.y - 1);
    expect(panelBox!.x + panelBox!.width).toBeLessThanOrEqual(windowBox!.x + windowBox!.width + 1);
    expect(panelBox!.y + panelBox!.height).toBeLessThanOrEqual(windowBox!.y + windowBox!.height + 1);
    expect(panelBox!.width).toBeLessThanOrEqual(281);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();

    await trigger.click();
    await expect(dialog).toBeVisible();
    await page.mouse.click(windowBox!.x + windowBox!.width - 24, windowBox!.y + windowBox!.height / 2);
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();

    await trigger.click();
    await dialog.getByRole('button', { name: 'Настройки', exact: true }).click();
    await expect(page).toHaveURL(/#\/settings\/connection$/);
    await expect(dialog).toHaveCount(0);
    await trigger.click();
    await expect(dialog.getByRole('navigation', { name: 'Разделы настроек' })).toBeVisible();
  });
}
