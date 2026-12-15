import { test, expect } from './acceptance-test.ts';

test.describe('Home demo schedule', () => {
  test.use({ timezoneId: 'Europe/Moscow' });

  test('marks today and pages through meeting dates across a year boundary', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-31T00:30:00+03:00'));
    await page.goto('/?preview=1#/home');

    const upcoming = page.getByRole('region', { name: 'Ближайшие совещания' });
    const days = upcoming.getByRole('list', { name: 'Демонстрационное расписание' }).getByRole('listitem');
    const previous = upcoming.getByRole('button', { name: 'Предыдущие даты' });
    const next = upcoming.getByRole('button', { name: 'Следующие даты' });
    await expect(days).toHaveCount(3);
    const today = days.nth(0).locator('time[aria-current="date"]');
    await expect(today).toHaveAttribute('datetime', '2026-12-31');
    await expect(today.locator('.home-schedule-day-number')).toHaveText('31');
    await expect(today.getByText('четверг', { exact: true })).toBeVisible();
    await expect(days.nth(0).getByText('Встреч нет')).toBeVisible();
    await expect(days.nth(0).getByRole('button')).toHaveCount(0);
    await expect(days.nth(1).locator('time').first()).toHaveAttribute('datetime', '2027-01-01');
    await expect(days.nth(1).getByText('10:00 · VINTEO · Тезис Агент · Личное', { exact: true })).toBeVisible();
    const sameDayMeetings = days.nth(1).getByRole('button');
    await expect(sameDayMeetings).toHaveCount(2);
    await expect(sameDayMeetings.nth(0)).toHaveAccessibleName('Настроить встречу «Проектный комитет»');
    await expect(sameDayMeetings.nth(1)).toHaveAccessibleName('Настроить встречу «Обсуждение итогов»');
    await sameDayMeetings.nth(1).press('Enter');
    const setup = page.getByRole('dialog', { name: 'Записать встречу' });
    await expect(setup.getByRole('textbox', { name: 'Название записи' })).toHaveValue('Обсуждение итогов');
    await expect(setup.getByRole('textbox', { name: 'Ссылка на встречу' })).toHaveValue('https://telemost.example/project-review');
    await page.keyboard.press('Escape');
    await expect(sameDayMeetings.nth(1)).toBeFocused();
    await expect(days.nth(2).locator('time').first()).toHaveAttribute('datetime', '2027-01-02');
    await expect(days.nth(2).getByText('14:30 · Zoom · Тезис Агент · Личное', { exact: true })).toBeVisible();
    await expect(days.nth(2).getByRole('button', { name: 'Настроить встречу «Подготовка пилота»' })).toBeVisible();

    await page.evaluate(() => document.fonts.ready);
    const surface = upcoming.locator('.home-schedule-surface');
    const surfaceHeight = () => surface.evaluate(element => element.getBoundingClientRect().height);
    const firstPageHeight = await surfaceHeight();
    await expect(previous).toBeDisabled();
    await next.press('Enter');
    await expect(next).toBeDisabled();
    await expect(upcoming.getByRole('status')).toHaveText('Страница расписания 2 из 2');
    await expect(days.nth(0).locator('time').first()).toHaveAttribute('datetime', '2027-01-03');
    await expect(days.nth(0).getByText('11:00 · Яндекс Телемост · Тезис Агент · Личное', { exact: true })).toBeVisible();
    await expect(days.nth(2).getByRole('button')).toHaveCount(1);
    await expect(today).toHaveCount(0);
    expect(await surfaceHeight()).toBeLessThan(firstPageHeight);
    await previous.click();
    await expect(previous).toBeDisabled();
    await expect(today).toBeVisible();
    expect(await surfaceHeight()).toBeCloseTo(firstPageHeight);
  });
});

// The preview query keeps model edits in memory; each Playwright context is
// separate from the user's browser and never loads data into localStorage.
test('creation controls expose their visible field labels', async ({ page }) => {
  await page.goto('/?preview=1#/home');
  const upcoming = page.getByRole('region', { name: 'Ближайшие совещания' });
  await expect(upcoming.getByText(/^Настройка по ссылке/)).toHaveCount(0);
  const projectMeeting = upcoming.getByRole('button', { name: 'Настроить встречу «Проектный комитет»' });
  await expect(projectMeeting.locator('..')).toHaveCSS('opacity', '1');
  await expect(projectMeeting).toHaveCSS('border-top-width', '0px');
  await expect(upcoming.locator('.home-event-row [title]')).toHaveCount(0);
  await projectMeeting.click();
  const meeting = page.getByRole('dialog', { name: 'Записать встречу' });
  await expect(meeting.getByText('Демонстрация: агент не подключается к встрече, запись имитируется.')).toBeVisible();
  await expect(meeting.getByRole('textbox', { name: 'Ссылка на встречу', exact: true })).toHaveValue('https://vks.sever.example/project-committee');
  await expect(meeting.getByRole('combobox', { name: 'Имя во встрече', exact: true })).toContainText('Тезис Агент');
  await expect(meeting.getByRole('textbox', { name: 'Название записи', exact: true })).toHaveValue('Проектный комитет');
  await expect(meeting.getByRole('combobox', { name: 'Пространство', exact: true })).toHaveValue('Личное');
  await meeting.getByRole('combobox', { name: 'Имя во встрече', exact: true }).click();
  await page.getByRole('option', { name: 'Своё имя', exact: true }).click();
  await expect(meeting.getByRole('textbox', { name: 'Своё имя', exact: true })).toBeVisible();
  await meeting.getByRole('button', { name: 'Отмена', exact: true }).click();
  await expect(projectMeeting).toBeFocused();

  await page.getByRole('button', { name: 'Добавить', exact: true }).click();
  await expect(page.getByRole('menuitem')).toHaveCount(2);
  await expect(page.getByRole('menuitem', { name: 'Записать встречу', exact: true })).toBeVisible();
  await page.getByRole('menuitem', { name: 'Загрузить файл', exact: true }).click();
  const upload = page.getByRole('dialog', { name: 'Загрузить запись' });
  await upload.getByLabel('Аудио- или видеофайл').setInputFiles({ name: 'example.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('test') });
  await expect(upload.getByRole('textbox', { name: 'Название записи', exact: true })).toBeVisible();
  await upload.getByRole('button', { name: 'Отмена', exact: true }).click();

  await page.getByRole('button', { name: /^Продолжить запись:/ }).click();
  const folder = page.getByRole('button', { name: 'Папка после отправки: Без папки', exact: true });
  await folder.press('Enter');
  const option = page.getByRole('menuitemradio', { name: 'Для разбора', exact: true });
  await expect(option).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(folder).toBeFocused();
  await folder.press('Enter');
  await option.click();
  await expect(page.getByRole('button', { name: 'Папка после отправки: Для разбора', exact: true })).toBeVisible();
});

for (const width of [1280, 900]) {
  test(`record actions are in the window toolbar at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    // Exercise the fallback independently of browser/OS sharing capabilities.
    await page.addInitScript(() => Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }));
    await page.goto('/?preview=1#/records');
    await page.getByTestId('record-row-project-committee').locator('.record-row-open').click();

    const toolbar = page.locator('.unified-window-toolbar');
    const back = toolbar.getByRole('button', { name: 'Назад', exact: true });
    const records = toolbar.getByRole('button', { name: 'Записи', exact: true });
    const actions = toolbar.getByRole('button', { name: 'Действия', exact: true });
    const share = toolbar.getByRole('button', { name: 'Поделиться', exact: true });
    for (const control of [back, records, actions, share]) {
      await expect(control).toBeVisible();
      await expect(control).toHaveCSS('height', '28px');
      const icon = control.locator('.material-symbols-rounded');
      await expect(icon).toHaveCSS('width', '16px');
      await expect(icon).toHaveCSS('height', '16px');
    }
    await expect(toolbar.getByRole('navigation')).toHaveCount(0);
    await expect(page.locator('.record-context-header')).toHaveCount(0);
    const bounds = await toolbar.boundingBox();
    const backBox = await back.boundingBox();
    const recordsBox = await records.boundingBox();
    const actionsBox = await actions.boundingBox();
    const shareBox = await share.boundingBox();
    expect(bounds && backBox && recordsBox && actionsBox && shareBox).toBeTruthy();
    expect(backBox!.x + backBox!.width).toBeLessThan(recordsBox!.x);
    expect(recordsBox!.x).toBeLessThan(bounds!.x + bounds!.width / 2);
    for (const box of [actionsBox!, shareBox!]) {
      expect(box.x).toBeGreaterThan(bounds!.x + bounds!.width / 2);
      expect(box.x + box.width).toBeLessThanOrEqual(bounds!.x + bounds!.width + 1);
    }

    await actions.click();
    await expect(page.getByRole('menuitem', { name: 'Переименовать' })).toBeVisible();
    await page.keyboard.press('Escape');
    await share.click();
    await expect(page.getByRole('dialog', { name: 'Поделиться резюме' })).toBeVisible();
    await page.keyboard.press('Escape');
    await records.click();
    await expect(page.locator('#focus-record-list')).toBeVisible();
    await page.keyboard.press('Escape');
    await back.click();
    await expect(page).toHaveURL(/#\/records$/);
  });
}

test('sharing uses the system sheet with the selected recording summary', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (data: ShareData) => { (window as Window & { sharedData?: ShareData }).sharedData = data; },
    });
  });
  await page.goto('/?preview=1#/records');
  await page.getByTestId('record-row-project-committee').locator('.record-row-open').click();
  await page.getByRole('button', { name: 'Поделиться', exact: true }).click();
  const data = await page.evaluate(() => (window as Window & { sharedData?: ShareData }).sharedData);
  expect(data?.title).toBe('Проектный комитет');
  expect(data?.text).toContain('Обсудили первый мобильный релиз');
  expect(data?.url).toBeUndefined();
  await expect(page.getByRole('dialog', { name: 'Поделиться резюме' })).toHaveCount(0);
});

test('cancelling system sharing does not open the fallback', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async () => { throw new DOMException('Cancelled', 'AbortError'); },
    });
  });
  await page.goto('/?preview=1#/records');
  await page.getByTestId('record-row-project-committee').locator('.record-row-open').click();
  await page.getByRole('button', { name: 'Поделиться', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Поделиться резюме' })).toHaveCount(0);
});

test('a failed system share offers the copy fallback', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async () => { throw new DOMException('Unavailable', 'NotAllowedError'); },
    });
  });
  await page.goto('/?preview=1#/records');
  await page.getByTestId('record-row-project-committee').locator('.record-row-open').click();
  await page.getByRole('button', { name: 'Поделиться', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Поделиться резюме' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: 'Резюме для передачи' })).toHaveValue(/Проектный комитет/);
  await expect(dialog.getByRole('button', { name: 'Копировать итоги' })).toBeEnabled();
});

test('return from a record restores the filtered list and selected row', async ({ page }) => {
  await page.goto('/?preview=1#/records');
  const query = page.getByRole('searchbox');
  await query.fill('комитет');
  const row = page.getByTestId('record-row-project-committee').locator('.record-row-open');
  await row.click();
  await expect(page.getByRole('navigation', { name: 'Основная навигация' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Назад', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Назад', exact: true }).click();
  await expect(page).toHaveURL(/#\/records$/);
  await expect(query).toHaveValue('комитет');
  await expect(row).toBeFocused();
});

test('renaming a record does not remove it from the panel inherited from a filtered list', async ({ page }) => {
  await page.goto('/?preview=1#/records');
  const query = page.getByRole('searchbox');
  await query.fill('Проектный комитет');
  await page.getByTestId('record-row-project-committee').locator('.record-row-open').click();
  await page.getByRole('button', { name: 'Записи', exact: true }).click();
  const list = page.locator('#focus-record-list');
  // The list is the catalogue, not the query results from the page of origin.
  await expect(list.getByRole('button', { name: /^Оперативное совещание,/ })).toBeVisible();
  await page.getByRole('button', { name: 'Действия', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Переименовать' }).click();
  await page.getByRole('textbox', { name: 'Новое название записи' }).fill('Итоги встречи');
  await page.getByRole('dialog', { name: 'Переименовать запись' }).getByRole('button', { name: 'Сохранить' }).click();
  await expect(list.getByRole('button', { name: /^Итоги встречи,/ })).toBeVisible();
  await expect(page.locator('.detail-list-notice')).toHaveCount(0);
  await page.getByRole('button', { name: 'Назад', exact: true }).click();
  await expect(query).toHaveValue('Проектный комитет');
  await expect(page.getByTestId('record-row-project-committee')).toHaveCount(0);
});

test('switching from search results preserves the original search for Back', async ({ page }) => {
  await page.goto('/?preview=1#/search/all');
  const query = page.getByRole('searchbox');
  await query.fill('Проектный комитет');
  await page.getByTestId('record-row-project-committee').locator('.record-row-open').click();
  await page.getByRole('button', { name: 'Записи', exact: true }).click();
  await page.locator('#focus-record-list').getByRole('button', { name: /^Оперативное совещание,/ }).click();
  await expect(page.getByRole('heading', { name: 'Оперативное совещание', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Назад', exact: true }).click();
  await expect(page).toHaveURL(/#\/search\/all$/);
  await expect(query).toHaveValue('Проектный комитет');
  await expect(page.getByTestId('record-row-project-committee')).toBeVisible();
});

test('Meta+K from a record returns to its existing search and focuses its query', async ({ page }) => {
  await page.goto('/?preview=1#/search/all');
  const query = page.getByRole('searchbox', { name: 'Поиск: Все записи' });
  await query.fill('Проектный комитет');
  await page.getByTestId('record-row-project-committee').locator('.record-row-open').click();
  await expect(page).toHaveURL(/#\/records\/project-committee\/summary\?search=1$/);
  await page.keyboard.press('Meta+k');
  await expect(page).toHaveURL(/#\/search\/all$/);
  await expect(query).toBeVisible();
  await expect(query).toHaveValue('Проектный комитет');
  await expect(query).toBeFocused();
});

test('Control+K from a folder record opens search within that folder', async ({ page }) => {
  await page.goto('/?preview=1#/spaces/project/folders/project-releases');
  await page.getByTestId('record-row-architecture-review').locator('.record-row-open').click();
  await page.keyboard.press('Control+k');
  await expect(page).toHaveURL(/#\/search\/folder\/project\/project-releases$/);
  const query = page.getByRole('searchbox', { name: /Релизы.*Проектный комитет/ });
  await expect(query).toBeVisible();
  await expect(query).toBeFocused();
  await expect(page.getByTestId('record-row-architecture-review')).toBeVisible();
  await expect(page.getByTestId('record-row-project-committee')).toHaveCount(0);
});

test('Meta+K from a direct scoped record opens search in the encoded space', async ({ page }) => {
  await page.goto('/?preview=1#/records/customer-interview/summary?area=pilot');
  await page.keyboard.press('Meta+k');
  await expect(page).toHaveURL(/#\/search\/area\/pilot$/);
  const query = page.getByRole('searchbox', { name: 'Поиск: Пилот с заказчиком' });
  await expect(query).toBeVisible();
  await expect(query).toBeFocused();
});

test('Meta+K does not navigate away from an open rename dialog', async ({ page }) => {
  await page.goto('/?preview=1#/records');
  await page.getByTestId('record-row-project-committee').locator('.record-row-open').click();
  await page.getByRole('button', { name: 'Действия', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Переименовать' }).click();
  const dialog = page.getByRole('dialog', { name: 'Переименовать запись' });
  const input = dialog.getByRole('textbox', { name: 'Новое название записи' });
  await input.fill('Черновик названия');
  const recordUrl = page.url();
  await page.keyboard.press('Meta+k');
  await expect(page).toHaveURL(recordUrl);
  await expect(dialog).toBeVisible();
  await expect(input).toHaveValue('Черновик названия');
  await expect(input).toBeFocused();
});

test('a folder catalogue ignores the originating search and stays selected during switching', async ({ page }) => {
  await page.goto('/?preview=1#/spaces/project/folders/project-releases');
  const query = page.getByRole('searchbox');
  await query.fill('Архитектурный комитет');
  await page.getByTestId('record-row-architecture-review').locator('.record-row-open').click();
  await page.getByRole('button', { name: 'Записи', exact: true }).click();
  const list = page.locator('#focus-record-list');
  await expect(page.locator('.focus-record-list-context')).toContainText('Релизы');
  await expect(list.getByRole('button', { name: /^Подготовка к релизу,/ })).toBeVisible();
  await expect(list.getByRole('button', { name: /^Проектный комитет,/ })).toHaveCount(0);
  await list.getByRole('button', { name: /^Подготовка к релизу,/ }).click();
  await expect(page.getByRole('heading', { name: 'Подготовка к релизу', exact: true })).toBeVisible();
  await expect(page.locator('.focus-record-list-context')).toContainText('Релизы');
  await expect(list.getByRole('button', { name: /^Архитектурный комитет,/ })).toBeVisible();
  await page.getByRole('button', { name: 'Назад', exact: true }).click();
  await expect(page).toHaveURL(/#\/spaces\/project\/folders\/project-releases$/);
  await expect(query).toHaveValue('Архитектурный комитет');
});

test('a direct record URL returns to the scope encoded in its address', async ({ page }) => {
  await page.goto('/?preview=1#/records/project-committee/summary?area=project');
  await expect(page.getByRole('button', { name: 'Записи', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Назад', exact: true }).click();
  await expect(page).toHaveURL(/#\/spaces\/project$/);
});

test('switching records keeps the original list as the return destination', async ({ page }) => {
  await page.goto('/?preview=1#/records');
  const original = page.getByTestId('record-row-project-committee').locator('.record-row-open');
  await original.click();
  await page.getByRole('tab', { name: /^Транскрипция/ }).click();
  await expect(page.getByRole('button', { name: 'Записи', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Записи', exact: true }).click();
  const other = page.locator('#focus-record-list [role=listitem] button:not([aria-current=true])').first();
  await expect(other).toBeVisible();
  await other.click();
  await expect(page).not.toHaveURL(/#\/records\/project-committee\//);
  await page.getByRole('button', { name: 'Назад', exact: true }).click();
  await expect(page).toHaveURL(/#\/records$/);
  await expect(original).toBeFocused();
});

test('closing the wide record list restores focus to its trigger', async ({ page }) => {
  await page.goto('/?preview=1#/records');
  await page.getByTestId('record-row-project-committee').locator('.record-row-open').click();
  const trigger = page.getByRole('button', { name: 'Записи', exact: true });
  await trigger.click();
  const close = page.getByRole('button', { name: 'Закрыть список записей' });
  await close.focus();
  await page.keyboard.press('Enter');
  await expect(close).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
});

test('closing the narrow record panel returns focus to its trigger', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 850 });
  await page.goto('/?preview=1#/records');
  await page.getByTestId('record-row-project-committee').locator('.record-row-open').click();
  const trigger = page.getByRole('button', { name: 'Записи', exact: true });
  await trigger.click();
  await expect(page.getByRole('complementary', { name: 'Записи текущего списка' })).toBeVisible();
  await page.getByRole('button', { name: 'Закрыть список записей' }).focus();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('complementary', { name: 'Записи текущего списка' })).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

for (const width of [1280, 900]) {
  test(`record list and properties can remain open together at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.goto('/?preview=1#/records');
    await page.getByTestId('record-row-project-committee').locator('.record-row-open').click();
    const records = page.getByRole('button', { name: 'Записи', exact: true });
    const properties = page.getByRole('button', { name: 'Свойства записи', exact: true });
    await expect(records).toHaveAttribute('aria-pressed', 'false');
    if (await properties.getAttribute('aria-pressed') === 'false') await properties.click();
    const info = page.getByRole('complementary', { name: 'Свойства записи' });
    await expect(info).toBeVisible();
    await records.click();
    const list = page.getByRole('complementary', { name: 'Записи текущего списка' });
    await expect(records).toHaveAttribute('aria-pressed', 'true');
    await expect(list).toBeVisible();
    await expect(info).toBeVisible();
    const listBox = await list.boundingBox();
    const infoBox = await info.boundingBox();
    expect(listBox && infoBox).toBeTruthy();
    expect(listBox!.x + listBox!.width).toBeLessThanOrEqual(infoBox!.x + 1);
    await list.getByRole('button', { name: /^Оперативное совещание, ВКС,/ }).click();
    await expect(page.getByRole('heading', { name: 'Оперативное совещание', exact: true })).toBeVisible();
    await expect(list).toBeVisible();
    await expect(info).toBeVisible();
    await expect(records).toHaveAttribute('aria-pressed', 'true');
    await properties.click();
    await expect(info).toHaveCount(0);
    await expect(list).toBeVisible();
    await expect(records).toHaveAttribute('aria-pressed', 'true');
    await properties.click();
    await expect(info).toBeVisible();
    if (width === 900) {
      // Reopening properties dismisses the list when there is insufficient space.
      await expect(list).toHaveCount(0);
      await expect(records).toHaveAttribute('aria-pressed', 'false');
      // The user can still explicitly open the list over the record.
      await records.click();
      await expect(list).toBeVisible();
      await expect(info).toBeVisible();
      await expect(records).toHaveAttribute('aria-pressed', 'true');
    } else {
      await expect(list).toBeVisible();
      await expect(records).toHaveAttribute('aria-pressed', 'true');
    }
    await records.click();
    await expect(list).toHaveCount(0);
    await expect(records).toHaveAttribute('aria-pressed', 'false');
    await expect(info).toBeVisible();
  });
}

test('the record list shows the source icon and accessible type for each entry', async ({ page }) => {
  await page.goto('/?preview=1#/records');
  await page.getByTestId('record-row-project-committee').locator('.record-row-open').click();
  await page.getByRole('button', { name: 'Записи', exact: true }).click();
  const list = page.getByRole('list', { name: 'Записи текущего списка' });
  for (const [name, type, glyph] of [
    ['Проектный комитет', 'Файл', 'upload_file'],
    ['Оперативное совещание', 'ВКС', 'videocam'],
    ['Обсуждение бюджета', 'Диктофон', 'graphic_eq'],
  ]) {
    const row = list.getByRole('button', { name: new RegExp(`^${name}, ${type},`) });
    await expect(row).toBeVisible();
    await expect(row.locator('.row-source')).toHaveText(glyph);
    await row.locator('.row-source').hover();
    await expect(page.getByRole('tooltip').filter({ hasText: type })).toBeVisible();
  }
});

test('a source opened from a conversation returns to that conversation', async ({ page }) => {
  await page.goto('/?preview=1#/assistant/dialog-decisions');
  const sources = page.getByRole('button', { name: 'Источники ответа: Проектный комитет' });
  await sources.click();
  await page.getByRole('dialog', { name: 'Источники ответа' }).getByRole('button', { name: 'Открыть запись' }).click();
  await expect(page).toHaveURL(/#\/records\//);
  await expect(page.getByRole('button', { name: 'Записи', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Назад', exact: true }).click();
  await expect(page).toHaveURL(/#\/assistant\/dialog-decisions$/);
  await expect(sources).toBeFocused();
});

for (const [surface, path, name] of [
  ['global', '/assistant/dialog-decisions', /^История диалогов:/],
  ['record', '/records/project-committee/assistant', /^История диалогов по записи:/],
] as const) {
  test(`${surface} Assistant closes history on immediate Escape with reduced motion`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`/?preview=1#${path}`);
    const switcher = page.getByRole('button', { name });
    const popup = page.locator('[data-chat-history]');
    await switcher.focus();
    await page.keyboard.press('ArrowDown');
    await expect(switcher).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(switcher).toHaveAttribute('aria-expanded', 'false');
    await expect(popup).toHaveCount(0);
    await expect(switcher).toBeFocused();

    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menu', { name })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(popup).toHaveCount(0);
    await expect(switcher).toBeFocused();
  });
}

test('the content conversation switcher preserves drafts and list navigation history', async ({ page }) => {
  await page.goto('/?preview=1#/assistant');
  await page.getByRole('button', { name: 'Открыть диалог: Что решили на проектном комитете?' }).click();
  const toolbar = page.locator('.unified-window-toolbar');
  const header = page.locator('[data-slot="chat-header"]');
  const switcher = header.getByRole('button', { name: /^История диалогов:/ });
  await expect(switcher).toBeVisible();
  await expect(page.getByRole('button', { name: /^История диалогов:/ })).toHaveCount(1);
  await expect(header).toHaveCount(1);
  await expect(page.locator('#page-toolbar-slot .assistant-window-toolbar')).toHaveCount(0);
  const breadcrumb = toolbar.getByRole('navigation', { name: 'Навигация страницы' });
  await expect(breadcrumb).toHaveText('Ассистент');
  await expect(breadcrumb.locator('[data-slot="breadcrumb-item"]')).toHaveCount(1);
  await expect(toolbar.getByRole('button', { name: 'Переключить навигацию' })).toBeVisible();
  await expect(header.getByRole('button', { name: /^Действия с диалогом:/ })).toBeVisible();

  const question = page.getByRole('textbox', { name: 'Вопрос Ассистенту' });
  await question.fill('Продолжить обсуждение комитета');
  const history = page.getByRole('menu', { name: /^История диалогов:/ });
  const allDialogs = history.getByRole('menuitem', { name: 'Все диалоги', exact: true });
  const newDialog = history.getByRole('menuitem', { name: 'Новый диалог', exact: true });
  const decisions = history.getByRole('menuitemradio', { name: /^Что решили на проектном комитете\?/ });
  const pilot = history.getByRole('menuitemradio', { name: /^Как подготовиться к пилоту\?/ });
  await switcher.press('ArrowDown');
  await expect(allDialogs).toBeFocused();
  await expect(decisions).toHaveAttribute('aria-checked', 'true');
  await allDialogs.press('ArrowDown');
  await expect(newDialog).toBeFocused();
  await newDialog.press('Escape');
  await expect(history).toBeHidden();
  await expect(switcher).toBeFocused();
  await switcher.click();
  await pilot.click();
  await expect(history).toBeHidden();
  await expect(page).toHaveURL(/#\/assistant\/dialog-pilot$/);
  await expect(question).toHaveValue('');

  await switcher.click();
  await expect(pilot).toHaveAttribute('aria-checked', 'true');
  await decisions.click();
  await expect(history).toBeHidden();
  await expect(page).toHaveURL(/#\/assistant\/dialog-decisions$/);
  await expect(question).toHaveValue('Продолжить обсуждение комитета');

  await toolbar.getByRole('button', { name: 'Назад по истории', exact: true }).click();
  await expect(page).toHaveURL(/#\/assistant$/);
  await expect(page.getByRole('heading', { name: 'Ассистент', exact: true })).toBeVisible();
  await toolbar.getByRole('button', { name: 'Вперёд по истории', exact: true }).click();
  await expect(page).toHaveURL(/#\/assistant\/dialog-decisions$/);
  await expect(question).toHaveValue('Продолжить обсуждение комитета');
  await expect(switcher).toHaveAccessibleName('История диалогов: Что решили на проектном комитете?');
});

test('a new conversation returns to all dialogs and reopens its draft from the content header', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 850 });
  await page.goto('/?preview=1#/assistant/dialog-decisions');
  const switcher = page.locator('[data-slot="chat-header"]').getByRole('button', { name: /^История диалогов:/ });
  await switcher.click();
  await page.getByRole('menuitem', { name: 'Новый диалог', exact: true }).click();
  await expect(page).not.toHaveURL(/dialog-decisions/);
  const createdUrl = page.url();
  const question = page.getByRole('textbox', { name: 'Вопрос Ассистенту' });
  await expect(question).toHaveValue('');
  await expect(page.getByTestId('question-bubble')).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Навигация страницы' })).toHaveText('Ассистент');
  await question.fill('Черновик нового разговора');
  await expect(switcher).toHaveAccessibleName('История диалогов: Черновик нового разговора');

  await switcher.click();
  await page.getByRole('menuitem', { name: 'Все диалоги', exact: true }).click();
  await expect(page).toHaveURL(/#\/assistant$/);
  await expect(page.getByRole('heading', { name: 'Ассистент', exact: true })).toBeVisible();
  await expect(page.locator('.assistant-window-toolbar')).toHaveCount(0);
  await expect(page.locator('[data-slot="chat-header"]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Открыть диалог: Что решили на проектном комитете?' })).toBeVisible();
  await page.getByRole('button', { name: 'Открыть диалог: Черновик нового разговора' }).click();
  await expect(page).toHaveURL(createdUrl);
  await expect(question).toHaveValue('Черновик нового разговора');
  await expect(switcher).toBeVisible();
});

test('scoped assistant lists, conversations and new dialogs keep one Assistant breadcrumb', async ({ page }) => {
  const breadcrumb = page.getByRole('navigation', { name: 'Навигация страницы' });
  for (const path of [
    '/spaces/project/assistant?area=project',
    '/spaces/project/assistant/dialog-decisions?area=project',
    '/spaces/project/assistant?area=project&folder=project-planning',
    '/spaces/project/assistant/dialog-decisions?area=project&folder=project-planning',
  ]) {
    await page.goto(`/?preview=1#${path}`);
    await expect(breadcrumb).toHaveText('Ассистент');
    await expect(breadcrumb.locator('[data-slot="breadcrumb-item"]')).toHaveCount(1);
  }
  await page.locator('[data-slot="chat-header"]').getByRole('button', { name: /^История диалогов:/ }).click();
  await page.getByRole('menuitem', { name: 'Новый диалог', exact: true }).click();
  await expect(page).toHaveURL(/#\/spaces\/project\/assistant\/[^?]+\?area=project&folder=project-planning$/);
  await expect(breadcrumb).toHaveText('Ассистент');
  await expect(breadcrumb.locator('[data-slot="breadcrumb-item"]')).toHaveCount(1);
  await expect(page.getByRole('button', { name: /^Источники ответа: Проектный комитет · Планирование/ })).toBeVisible();
  await breadcrumb.getByRole('button', { name: 'Ассистент', exact: true }).click();
  await expect(page).toHaveURL(/#\/spaces\/project\/assistant\?area=project&folder=project-planning$/);
  await expect(page.getByRole('heading', { name: 'Ассистент', exact: true })).toBeVisible();
  await expect(breadcrumb.getByRole('button', { name: 'Ассистент', exact: true })).toHaveCount(0);
});

test('space records keep date and duration together and open Assistant from More', async ({ page }) => {
  await page.setViewportSize({ width: 1197, height: 901 });
  await page.goto('/?preview=1#/spaces/demo-scale-platform');

  const list = page.getByRole('region', { name: 'Список записей' });
  const record = list.getByRole('button', { name: /^Рабочая синхронизация: разработка платформы \(демо\) .*мин .*ВКС,/ });
  await expect(record).toBeVisible();
  const [titleCenter, dateCenter, durationCenter] = await record.evaluate(element =>
    ['.compact-row-top', '.row-date', '.row-duration'].map(selector => {
      const bounds = element.querySelector(selector)!.getBoundingClientRect();
      return bounds.top + bounds.height / 2;
    }),
  );
  expect(dateCenter).toBeCloseTo(durationCenter, 0);
  expect(titleCenter).toBeCloseTo(dateCenter, 0);

  const header = page.locator('.library-panel-header');
  await expect(header.getByRole('button', { name: 'Ассистент', exact: true })).toHaveCount(0);
  const more = header.getByRole('button', { name: 'Ещё', exact: true });
  await expect(more.locator('.material-symbols-rounded')).toHaveText('more_vert');
  await more.click();
  await expect(more).toHaveAttribute('aria-expanded', 'true');
  const menu = page.getByRole('menu');
  await menu.getByRole('menuitem', { name: 'Ассистент', exact: true }).click();
  await expect(page).toHaveURL(/#\/spaces\/demo-scale-platform\/assistant\/[^?]+\?area=demo-scale-platform$/);
  await expect(page.getByRole('textbox', { name: 'Вопрос Ассистенту' })).toBeVisible();
});

test('a direct record link does not invent a source collection', async ({ page }) => {
  await page.goto('/?preview=1#/records/project-committee/summary');
  await expect(page.getByRole('button', { name: 'Назад', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Записи', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Назад', exact: true }).click();
  await expect(page).toHaveURL(/#\/records$/);
});

for (const [name, path] of [['filtered library', '/records'], ['search results', '/search/all']] as const) {
  test(`reloading a record from ${name} does not offer a reconstructed list`, async ({ page }) => {
    await page.goto(`/?preview=1#${path}`);
    await page.getByRole('searchbox').fill('комитет');
    await page.getByTestId('record-row-project-committee').locator('.record-row-open').click();
    await expect(page.getByRole('button', { name: 'Записи', exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('button', { name: 'Назад', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Записи', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Назад', exact: true }).click();
    await expect(page).toHaveURL(name === 'search results' ? /#\/search\/all$/ : /#\/records$/);
  });
}

test('opening properties in a narrow window closes the record list', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 850 });
  await page.goto('/?preview=1#/records');
  await page.getByTestId('record-row-project-committee').locator('.record-row-open').click();
  const list = page.getByRole('button', { name: 'Записи', exact: true });
  const properties = page.getByRole('button', { name: 'Свойства записи', exact: true });
  if (await properties.getAttribute('aria-pressed') === 'true') await properties.click();
  await list.click();
  await expect(list).toHaveAttribute('aria-expanded', 'true');
  await properties.click();
  await expect(list).toHaveAttribute('aria-expanded', 'false');
  await expect(properties).toHaveAttribute('aria-expanded', 'true');
  await expect(properties).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(properties).toHaveAttribute('aria-expanded', 'false');
  await expect(properties).toBeFocused();
});

test('shrinking the window closes the open record list and restores focus', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.goto('/?preview=1#/records');
  await page.getByTestId('record-row-project-committee').locator('.record-row-open').click();
  const list = page.getByRole('button', { name: 'Записи', exact: true });
  const properties = page.getByRole('button', { name: 'Свойства записи', exact: true });
  if (await properties.getAttribute('aria-pressed') === 'false') await properties.click();
  await list.click();
  await page.getByRole('button', { name: 'Закрыть список записей' }).focus();
  await page.setViewportSize({ width: 900, height: 850 });
  await expect(list).toHaveAttribute('aria-expanded', 'false');
  await expect(properties).toHaveAttribute('aria-expanded', 'true');
  await expect(list).toBeFocused();
});

test('home recent records offer all records and return to home', async ({ page }) => {
  await page.goto('/?preview=1#/home');
  await page.getByTestId('meeting-card-project-committee').click();
  await page.getByRole('button', { name: 'Записи', exact: true }).click();
  const list = page.locator('#focus-record-list');
  await expect(list.getByRole('button', { name: /^Обсуждение бюджета,/ })).toBeVisible();
  await list.getByRole('button', { name: /Оперативное совещание/ }).click();
  await expect(page.getByRole('heading', { name: 'Оперативное совещание' })).toBeVisible();
  await page.locator('.unified-window-toolbar').getByRole('button', { name: 'Назад', exact: true }).click();
  await expect(page).toHaveURL(/#\/home$/);
});

test('meeting preparation retries, cites each source and reuses the result on return', async ({ page }) => {
  let requests = 0;
  let releaseFirstResponse: () => void = () => {};
  const firstResponse = new Promise<void>(resolve => { releaseFirstResponse = resolve; });
  await page.route('**/api/thesis-assistant/status', route => route.fulfill({ json: { live: true } }));
  await page.route('**/api/thesis-assistant/preparation', async route => {
    requests++;
    const body = route.request().postDataJSON();
    const ids = body.sources.map((source: { recordId: string }) => source.recordId);
    expect(body.meetingTitle).toBe('Проектный комитет');
    expect(ids).toEqual(expect.arrayContaining(['project-committee', 'team-sync']));
    expect(ids).not.toContain('budget-discussion');
    if (requests === 1) {
      await firstResponse;
      return route.fulfill({ status: 503, json: { error: 'Сервис временно недоступен.' } });
    }
    return route.fulfill({ json: {
      decisions: [{ text: 'В релиз войдёт диктофон.', recordId: 'project-committee' }],
      questions: [{ text: 'Получено ли подтверждение администратора?', recordId: 'team-sync' }],
    } });
  });
  await page.goto('/?preview=1#/home');
  const continuation = page.getByRole('region', { name: 'Продолжить работу' });
  const card = continuation.getByRole('region', { name: 'К встрече «Проектный комитет»' });
  const progress = card.locator('[data-slot="item-actions"]').getByText('Ассистент готовит сводку…', { exact: true });
  await expect(progress).toBeVisible();
  await expect(card.getByRole('status')).toContainText('Ассистент готовит сводку…');
  releaseFirstResponse();
  await expect(card.getByRole('alert')).toContainText('Сервис временно недоступен.');
  await expect(progress).toHaveCount(0);
  await card.getByRole('button', { name: 'Повторить' }).click();
  await expect(card.getByRole('status')).toContainText('1 решение · 1 открытый вопрос');
  await expect(progress).toHaveCount(0);
  const disclosure = card.getByRole('button', { name: 'К встрече «Проектный комитет»' });
  const sources = card.getByRole('button', { name: /^Источник для/ });
  await expect(disclosure).toHaveAttribute('aria-expanded', 'false');
  await expect(sources).toHaveCount(0);
  await disclosure.press('Enter');
  await expect(disclosure).toHaveAttribute('aria-expanded', 'true');
  await expect(disclosure).toBeFocused();
  await expect(card.getByRole('heading', { name: 'Решения', exact: true })).toBeVisible();
  await expect(card.getByRole('heading', { name: 'Открытые вопросы' })).toBeVisible();
  await expect(card.getByRole('listitem')).toHaveCount(2);
  await expect(sources).toHaveCount(2);
  await expect(card.getByRole('listitem').first()).toContainText('В релиз войдёт диктофон.');
  await expect(sources.first()).not.toContainText('В релиз войдёт диктофон.');
  await sources.first().focus();
  await expect(page.getByRole('tooltip')).toContainText('Проектный комитет ·');
  for (const [index, id] of ['project-committee', 'team-sync'].entries()) {
    const source = sources.nth(index);
    await source.press('Enter');
    await expect(page).toHaveURL(new RegExp(`#/records/${id}/summary$`));
    await page.locator('.unified-window-toolbar').getByRole('button', { name: 'Назад', exact: true }).click();
    await expect(source).toBeFocused();
  }
  await page.getByRole('button', { name: 'Следующие даты' }).click();
  await expect(card).toBeVisible();
  await page.getByRole('switch', { name: 'Показать примеры совещаний' }).click();
  await expect(card).toHaveCount(0);
  await expect(continuation.getByRole('button', { name: /^Продолжить запись/ })).toBeVisible();
  await page.getByRole('switch', { name: 'Показать примеры совещаний' }).click();
  await expect(sources).toHaveCount(2);
  await disclosure.press('Space');
  await expect(disclosure).toHaveAttribute('aria-expanded', 'false');
  await expect(sources).toHaveCount(0);
  expect(requests).toBe(2);
});

test('meeting preparation replaces the cached summary citation after a transcript edit', async ({ page }) => {
  const changedText = 'Решили выпускать мобильный клиент в пятницу.';
  let requests = 0;
  await page.route('**/api/thesis-assistant/status', route => route.fulfill({ json: { live: true } }));
  await page.route('**/api/thesis-assistant/preparation', route => {
    const source = route.request().postDataJSON().sources.find((s: { recordId: string }) => s.recordId === 'project-committee');
    requests++;
    expect(source.material).toBe(requests === 1 ? 'summary' : 'transcript');
    if (requests > 1) expect(source.text).toContain(changedText);
    return route.fulfill({ json: { decisions: [{
      recordId: source.recordId, text: requests === 1 ? 'Первый мобильный релиз' : changedText,
    }], questions: [] } });
  });
  await page.goto('/?preview=1#/home');
  const card = page.getByRole('region', { name: 'К встрече «Проектный комитет»' });
  await card.getByText('К встрече «Проектный комитет»', { exact: true }).click();
  await card.getByRole('button', { name: /^Источник для «Первый мобильный релиз»/ }).click();
  await page.getByRole('tab', { name: /Транскрипция/ }).click();
  await page.locator('.transcript-segment').first().hover();
  await page.getByRole('button', { name: 'Редактировать реплику 00:00' }).click();
  await page.getByRole('textbox', { name: 'Текст реплики' }).fill(changedText);
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await page.locator('.unified-window-toolbar').getByRole('button', { name: 'Назад', exact: true }).click();
  await expect(card.getByRole('listitem').filter({ hasText: changedText })).toBeVisible();
  await card.getByRole('button', { name: `Источник для «${changedText}»` }).click();
  await expect(page).toHaveURL(/#\/records\/project-committee\/transcript$/);
  expect(requests).toBe(2);
});

test('home continuation offers all records and returns to home', async ({ page }) => {
  await page.goto('/?preview=1#/home');
  await page.getByRole('button', { name: /Открыть запись: Планирование пилота/ }).click();
  await page.getByRole('button', { name: 'Записи', exact: true }).click();
  const list = page.locator('#focus-record-list');
  await expect(list.getByRole('button', { name: /^Проектный комитет,/ })).toBeVisible();
  await list.getByRole('button', { name: /Обсуждение пилота/ }).click();
  await page.locator('.unified-window-toolbar').getByRole('button', { name: 'Назад', exact: true }).click();
  await expect(page).toHaveURL(/#\/home$/);
});
