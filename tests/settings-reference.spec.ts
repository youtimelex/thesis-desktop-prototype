import {test,expect} from '@playwright/test';
const sections = ['Оформление', 'Запись и обработка', 'Аккаунт', 'Уведомления', 'Хранилище', 'Подключение'];

for (const theme of ['light', 'dark']) {
  for (const width of [390, 720, 1280, 2047]) {
    test(`settings reference ${theme} ${width}`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 1000 });
      await page.addInitScript(theme => localStorage.setItem('thesis-vini-home-appearance-v1', JSON.stringify({ theme, colorway: 'blue' })), theme);
      await page.goto('/#/home');
      const compact = width <= 1150;
      const nav = page.getByRole('navigation', { name: 'Разделы настроек' });
      const openNavigation = async () => {
        if (compact) {
          await expect(page.getByRole('dialog', { name: 'Навигация', exact: true })).toBeHidden();
          await page.getByRole('button', { name: 'Переключить навигацию' }).click();
        }
      };
      const selectSection = async (label: string) => {
        await openNavigation();
        await nav.getByRole('button', { name: label, exact: true }).click();
        await expect(page.getByRole('heading', { name: label, exact: true, level: 1 })).toBeVisible();
      };

      await openNavigation();
      await page.getByRole('button', { name: 'Настройки', exact: true }).click();
      await expect(page.getByRole('navigation', { name: 'Основная навигация' })).toHaveCount(0);
      for (const section of sections) {
        await selectSection(section);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        expect((await page.locator('.settings-content').boundingBox())!.width).toBeLessThanOrEqual(764);
        await page.screenshot({ path: testInfo.outputPath(`settings-${section}.png`) });
      }

      await selectSection('Хранилище');
      const rows = page.locator('.storage-stat');
      await expect(rows).toHaveCount(3);
      await expect(rows.first()).toHaveCSS('border-top-width', '0px');
      await expect(rows.last()).toHaveCSS('border-bottom-width', '0px');

      await selectSection('Запись и обработка');
      await expect(page.getByRole('heading', { name: 'Микрофон', exact: true })).toBeVisible();
      await expect(page.getByText('Диктофон запрашивает доступ к микрофону', { exact: false })).toBeVisible();
      await expect(page.getByRole('switch')).toHaveCount(0);
      await expect(page.getByRole('combobox')).toHaveCount(0);
      await expect(page.getByRole('note')).toHaveCount(0);
      await page.addScriptTag({ path: 'node_modules/axe-core/axe.min.js' });
      const violations = await page.evaluate(async () =>
        (await (window as any).axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] } })).violations.map((violation: any) => violation.id));
      expect(violations).toEqual([]);

      await openNavigation();
      await expect(nav.getByRole('textbox', { name: 'Поиск разделов настроек' })).toHaveCount(0);
      const back = page.getByRole('button', { name: 'Назад в приложение', exact: true });
      await back.click();
      await openNavigation();
      await expect(page.getByRole('navigation', { name: 'Основная навигация' })).toBeVisible();
    });
  }
}
test('settings returns to source and selects theme',async({page})=>{
 await page.goto('/#/assistant');await page.getByRole('button',{name:'Настройки',exact:true}).click();await page.getByRole('button',{name:'Оформление',exact:true}).focus();await page.keyboard.press('Enter');
 await page.getByRole('combobox',{name:'Тема оформления'}).click();await page.getByRole('option',{name:'Светлая',exact:true}).click();
 await page.getByRole('button',{name:'Аккаунт',exact:true}).click();await page.getByRole('button',{name:'Назад в приложение'}).click();await expect(page.getByRole('heading',{name:'Ассистент',exact:true})).toBeVisible();
});

test('settings show the available recording and notification features', async ({ page }) => {
  await page.goto('/?preview=1#/settings/connection');
  const facts = page.locator('.connection-facts');
  await expect(facts).toContainText('Демонстрационный SSO');
  expect((await facts.boundingBox())!.height).toBeLessThan(62);
  await expect(page.getByText('Адрес сохранён', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Демонстрация сети' })).toHaveCount(0);

  await page.goto('/?preview=1#/settings/recording');
  await expect(page.getByRole('heading', { name: 'Микрофон', exact: true })).toBeVisible();
  await expect(page.getByText('Не подключено', { exact: true })).toHaveCount(0);
  await page.goto('/?preview=1#/settings/notifications');
  await expect(page.getByRole('switch')).toHaveCount(0);
  await expect(page.getByText(/Системные уведомления пока недоступны/)).toBeVisible();
  await page.getByRole('button', { name: 'Открыть список записей' }).click();
  await expect(page).toHaveURL(/#\/records$/);

  await page.goto('/?preview=1#/settings/storage');
  await expect(page.locator('.storage-stat').filter({ hasText: 'Записи диктофона' })).toBeVisible();
  await expect(page.getByText('В режиме просмотра новые диалоги и изменения истории сбрасываются после перезагрузки.')).toBeVisible();
  await page.getByRole('button', { name: 'Папки без пространства' }).click();
  await expect(page).toHaveURL(/#\/spaces\/legacy\/folders$/);
});

test('default appearance uses VINTEO Orange with neutral surfaces', async ({ page }) => {
  await page.goto('/#/settings/appearance');
  const palette = page.getByRole('combobox', { name: 'Брендовая палитра' });
  const tint = page.getByRole('switch', { name: 'Применять цвет к основным поверхностям' });
  await expect(palette).toContainText('VINTEO · Оранжевая');
  await expect(tint).not.toBeChecked();

  await palette.click();
  await page.getByRole('option', { name: 'VINi · Синяя' }).click();
  await tint.click();
  await page.reload();
  await expect(palette).toContainText('VINi · Синяя');
  await expect(tint).toBeChecked();
});

for (const [theme, width] of [['light', 1280], ['dark', 390]] as const) {
  test(`custom brand and main surfaces in ${theme} at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(theme => {
      const key = 'thesis-vini-home-appearance-v1';
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ theme, colorway: 'neutral', presetBrandMain: true }));
    }, theme);
    await page.goto('/#/settings/appearance');
    const palette = page.getByRole('combobox', { name: 'Брендовая палитра' });
    const hex = page.getByRole('textbox', { name: 'Цвет бренда', exact: true });
    const picker = page.getByLabel('Выбрать цвет бренда');
    const tint = page.getByRole('switch', { name: 'Применять цвет к основным поверхностям' });
    const colors = () => page.locator('html').evaluate(root => {
      const style = getComputedStyle(root);
      return {
        main: ['space', 'base', 'surface', 'surface-hover'].map(role => style.getPropertyValue(`--vini-theme-main-${role}`)),
        accent: style.getPropertyValue('--vini-theme-acc-fill'),
        recording: style.getPropertyValue('--vini-theme-error-fill'),
      };
    });

    const neutral = await colors();
    await palette.click();
    await page.getByRole('option', { name: 'VINTEO · Оранжевая' }).click();
    await expect(tint).toBeChecked();
    const orange = await colors();
    expect(orange.main).not.toEqual(neutral.main);
    await palette.click();
    await page.getByRole('option', { name: 'Свой цвет…' }).click();
    await expect(tint).not.toBeChecked();
    const initial = await colors();
    expect(initial.main).toEqual(neutral.main);
    expect(initial.accent).not.toBe(orange.accent);
    await hex.fill('a2c');
    await hex.press('Enter');
    await expect(hex).toHaveValue('#AA22CC');
    const accentOnly = await colors();
    expect(accentOnly.accent).not.toBe(initial.accent);
    expect(accentOnly.main).toEqual(initial.main);
    expect(accentOnly.recording).toBe(initial.recording);

    await hex.fill('bad hex');
    await hex.press('Tab');
    await expect(hex).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByRole('alert')).toContainText('Введите HEX');
    expect(await colors()).toEqual(accentOnly);
    await picker.fill('#4488cc');
    await expect(hex).toHaveValue('#4488CC');
    await expect(hex).not.toHaveAttribute('aria-invalid', 'true');
    const beforeTint = await colors();
    await tint.press('Space');
    await expect(tint).toBeChecked();
    const tinted = await colors();
    expect(tinted.main).not.toEqual(beforeTint.main);
    expect(tinted.accent).toBe(beforeTint.accent);
    expect(tinted.recording).toBe(beforeTint.recording);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

    await page.reload();
    await expect(hex).toHaveValue('#4488CC');
    await expect(tint).toBeChecked();
    expect(await colors()).toEqual(tinted);
    await tint.click();
    expect(await colors()).toEqual(beforeTint);
    await palette.click();
    await page.getByRole('option', { name: 'VINi · Синяя' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-colorway', 'blue');
    await expect(hex).toHaveCount(0);
    await expect(tint).toBeChecked();
    await palette.click();
    await page.getByRole('option', { name: 'Свой цвет…' }).click();
    await expect(hex).toHaveValue('#4488CC');
    await expect(tint).not.toBeChecked();
    await page.reload();
    await expect(tint).not.toBeChecked();
    expect(await colors()).toEqual(beforeTint);
  });

  test(`preset accents stay the same with neutral main surfaces in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(theme => {
      const key = 'thesis-vini-home-appearance-v1';
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ theme, colorway: 'neutral', presetBrandMain: true }));
    }, theme);
    await page.goto('/#/settings/appearance');
    const palette = page.getByRole('combobox', { name: 'Брендовая палитра' });
    const tint = page.getByRole('switch', { name: 'Применять цвет к основным поверхностям' });
    const colors = () => page.locator('html').evaluate(root => {
      const style = getComputedStyle(root);
      return {
        main: ['space', 'base', 'surface', 'surface-hover', 'foreground-primary']
          .map(role => style.getPropertyValue(`--vini-theme-main-${role}`)),
        accent: style.getPropertyValue('--vini-theme-acc-fill'),
        recording: style.getPropertyValue('--vini-theme-error-fill'),
      };
    });
    await expect(tint).toBeChecked();
    const neutral = await colors();
    for (const [mode, label] of [['orange', 'VINTEO · Оранжевая'], ['blue', 'VINi · Синяя']] as const) {
      await palette.click();
      await page.getByRole('option', { name: label }).click();
      await expect(page.locator('html')).toHaveAttribute('data-colorway', mode);
      const branded = await colors();
      expect(branded.main).not.toEqual(neutral.main);
      await tint.press('Space');
      await expect(tint).not.toBeChecked();
      const accentOnly = { ...branded, main: neutral.main };
      expect(await colors()).toEqual(accentOnly);
      await page.reload();
      await expect(tint).not.toBeChecked();
      expect(await colors()).toEqual(accentOnly);
      await tint.click();
      expect(await colors()).toEqual(branded);
    }

    await palette.click();
    await page.getByRole('option', { name: 'VINi · Нейтральная' }).click();
    await tint.click();
    await expect(tint).not.toBeChecked();
    expect(await colors()).toEqual(neutral);
  });
}

test('settings version is centered at the bottom and scrolls below long content', async ({ page }) => {
  await page.setViewportSize({ width: 1311, height: 955 });
  await page.goto('/?preview=1#/settings/appearance');
  const scroll = page.locator('.settings-page');
  const version = page.getByText('VINTEO Тезис · 1.0.0', { exact: true });
  await expect(version).toBeInViewport();
  const viewport = (await scroll.boundingBox())!;
  const footer = (await version.boundingBox())!;
  expect(Math.abs(viewport.x + viewport.width / 2 - footer.x - footer.width / 2)).toBeLessThan(2);
  expect(viewport.y + viewport.height - footer.y - footer.height).toBeCloseTo(12, 0);

  await page.setViewportSize({ width: 390, height: 560 });
  const palette = page.getByRole('combobox', { name: 'Брендовая палитра' });
  await palette.click();
  await page.getByRole('option', { name: 'Свой цвет…' }).click();
  await version.scrollIntoViewIfNeeded();
  await expect(version).toBeInViewport();
  const panel = (await page.locator('.settings-panel').boundingBox())!;
  const narrowFooter = (await version.boundingBox())!;
  expect(narrowFooter.y).toBeGreaterThanOrEqual(panel.y + panel.height);
});

