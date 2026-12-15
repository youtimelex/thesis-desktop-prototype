import { expect, test, type Page } from './acceptance-test.ts';

async function pinFromCatalogue(page: Page, name: string) {
  const catalogue = page.getByRole('table', { name: 'Пространства' });
  await catalogue.getByRole('button', { name: `Действия пространства: ${name}`, exact: true }).click();
  await page.getByRole('menuitem', { name: 'Закрепить в боковой панели', exact: true }).click();
}

test('the catalogue shortcut counts all spaces and can create one from its menu', async ({ page }) => {
  await page.goto('/?preview=1#/spaces');
  await page.mouse.move(600, 120);
  const nav = page.getByRole('navigation', { name: 'Пространства', exact: true });
  const catalogue = nav.getByRole('button', { name: 'Все пространства', exact: true });
  const badge = catalogue.locator('xpath=ancestor::li[1]').locator('[data-slot="sidebar-menu-badge"]');
  const actions = nav.getByRole('button', { name: 'Действия со всеми пространствами', exact: true });
  const rows = page.getByRole('table', { name: 'Пространства' }).locator('tbody tr');
  await expect(rows.first()).toBeVisible();
  const total = await rows.count();
  await expect(badge).toHaveText(String(total));
  await expect(badge).toBeVisible();
  await expect(actions).toHaveCSS('opacity', '0');
  await catalogue.hover();
  await expect(badge).toBeHidden();
  await expect(actions).toHaveCSS('opacity', '1');

  await catalogue.focus();
  await page.keyboard.press('Tab');
  await expect(actions).toBeFocused();
  await page.keyboard.press('Enter');
  const create = page.getByRole('menuitem', { name: 'Создать пространство', exact: true });
  await expect(create).toBeFocused();
  await page.keyboard.press('Enter');
  const form = page.getByRole('dialog', { name: 'Новое пространство', exact: true });
  const name = form.getByRole('textbox', { name: 'Название пространства' });
  await expect(name).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(form).toBeHidden();
  await expect(actions).toBeFocused();

  await actions.click();
  await create.click();
  await name.fill('Пространство из боковой панели');
  await form.getByRole('button', { name: 'Создать пространство', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Пространство из боковой панели', exact: true })).toBeVisible();
  await expect(catalogue).toHaveAccessibleDescription(`Всего пространств: ${total + 1}`);
  await catalogue.click();
  await expect(rows).toHaveCount(total + 1);
});

test('workspace counts match the catalogue and leave their menu usable', async ({ page }) => {
  await page.goto('/?preview=1#/spaces');
  await page.mouse.move(600, 120);
  const nav = page.getByRole('navigation', { name: 'Пространства', exact: true });
  for (const [name, expected] of [['Личное', '5'], ['Проектный комитет', '6'], ['Пилот с заказчиком', '4']]) {
    if (name !== 'Личное') await pinFromCatalogue(page, name);
    const button = nav.getByRole('button', { name: `Пространство: ${name}`, exact: true });
    const item = button.locator('xpath=ancestor::li[1]');
    const row = page.getByRole('row').filter({ has: page.getByRole('button', { name: `Открыть пространство: ${name}`, exact: true }) });
    await expect(item.locator('[data-slot="sidebar-menu-badge"]')).toHaveText(expected);
    await expect(item.locator('[data-slot="sidebar-menu-badge"]')).toBeVisible();
    await expect(row.locator('.workspace-number-column').first()).toHaveText(expected);
    await expect(button).toHaveAccessibleDescription(/запис/);
  }

  const project = nav.getByRole('button', { name: 'Пространство: Проектный комитет', exact: true });
  const item = project.locator('xpath=ancestor::li[1]');
  await project.hover();
  await expect(item.locator('[data-slot="sidebar-menu-badge"]')).toBeHidden();
  const actions = item.getByRole('button', { name: 'Действия пространства: Проектный комитет' });
  await expect(actions).toBeVisible();
  await actions.click();
  await expect(page.getByRole('menuitem', { name: 'Управление папками' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(actions).toBeFocused();

  await page.getByRole('button', { name: 'Создать пространство', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Новое пространство' });
  const longName = 'Тестовое пространство с очень длинным названием для проверки боковой панели';
  await dialog.getByRole('textbox', { name: 'Название пространства' }).fill(longName);
  await dialog.getByRole('button', { name: 'Создать пространство', exact: true }).click();
  await page.getByRole('button', {name:'Ещё', exact:true}).click();
  await page.getByRole('menuitem', {name:'Закрепить в боковой панели', exact:true}).click();
  const created = nav.getByRole('button', { name: `Пространство: ${longName}`, exact: true });
  const createdBadge = created.locator('xpath=ancestor::li[1]').locator('[data-slot="sidebar-menu-badge"]');
  await expect(createdBadge).toHaveText('0');
  await expect(created).toHaveAccessibleDescription('0 записей');
  const [labelBox, badgeBox] = await Promise.all([created.locator('span').last().boundingBox(), createdBadge.boundingBox()]);
  expect(labelBox && badgeBox).toBeTruthy();
  expect(labelBox!.x + labelBox!.width).toBeLessThanOrEqual(badgeBox!.x);
});

test('counts are available in compact navigation', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 850 });
  await page.goto('/?preview=1#/spaces');
  await pinFromCatalogue(page, 'Проектный комитет');
  await page.getByRole('button', { name: 'Переключить навигацию' }).click();
  const dialog = page.getByRole('dialog', { name: 'Навигация' });
  const nav = dialog.getByRole('navigation', { name: 'Пространства', exact: true });
  const project = nav.getByRole('button', { name: 'Пространство: Проектный комитет', exact: true });
  await expect(project.locator('xpath=ancestor::li[1]').locator('[data-slot="sidebar-menu-badge"]')).toHaveText('6');
  await expect(project).toHaveAccessibleDescription(/6 записей/);
  await project.click();
  await expect(page).toHaveURL(/#\/spaces\/project$/);
  await expect(dialog).toHaveCount(0);
});

for (const dismissal of ['outside', 'trigger'] as const) {
  test(`closing an inactive workspace menu by ${dismissal} restores its count after the pointer leaves`, async ({ page }) => {
    await page.goto('/?preview=1#/spaces/project');
    const nav = page.getByRole('navigation', { name: 'Пространства', exact: true });
    const personal = nav.getByRole('button', { name: 'Пространство: Личное', exact: true });
    const item = personal.locator('xpath=ancestor::li[1]');
    const actions = item.getByRole('button', { name: 'Действия пространства: Личное', exact: true });
    const badge = item.locator('[data-slot="sidebar-menu-badge"]');
    const heading = page.getByRole('heading', { name: 'Проектный комитет', exact: true });
    await personal.hover();
    await actions.click();
    await expect(page.getByRole('menuitem', { name: 'Управление папками', exact: true })).toBeVisible();

    if (dismissal === 'trigger') {
      await actions.click();
    } else {
      const box = await heading.boundingBox();
      expect(box).toBeTruthy();
      await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
    }
    await expect(page.getByRole('menu')).toHaveCount(0);
    await heading.hover();
    await expect(actions).toHaveCSS('opacity', '0');
    await expect(badge).toBeVisible();
    await expect(badge).toHaveText('5');
    await expect(page).toHaveURL(/#\/spaces\/project$/);
    await expect(nav.getByRole('button', { name: 'Все пространства', exact: true })).toHaveAttribute('aria-current', 'location');
  });
}

test('keyboard dismissal preserves focus return and forward navigation', async ({ page }) => {
  await page.goto('/?preview=1#/spaces/project');
  await page.mouse.move(600, 120);
  const nav = page.getByRole('navigation', { name: 'Пространства', exact: true });
  const personal = nav.getByRole('button', { name: 'Пространство: Личное', exact: true });
  const item = personal.locator('xpath=ancestor::li[1]');
  const actions = item.getByRole('button', { name: 'Действия пространства: Личное', exact: true });
  const badge = item.locator('[data-slot="sidebar-menu-badge"]');
  await personal.focus();
  await page.keyboard.press('Tab');
  await expect(actions).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Управление папками', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(actions).toBeFocused();
  await expect(actions).toHaveCSS('opacity', '1');
  await expect(badge).toBeHidden();
  await page.keyboard.press('Tab');
  await expect(actions).not.toBeFocused();
  await expect(actions).toHaveCSS('opacity', '0');
  await expect(badge).toBeVisible();

  await personal.focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Управление папками', exact: true })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Управление папками', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(nav.getByRole('button', { name: 'Все пространства', exact: true })).toBeFocused();
  await expect(actions).toHaveCSS('opacity', '0');
  await expect(badge).toBeVisible();
  await expect(page).toHaveURL(/#\/spaces\/project$/);
});

test.describe('a pointer without hover', () => {
  test.use({ hasTouch: true });
  test('the compact navigation can create a space by touch', async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 850 });
    await page.goto('/?preview=1#/home');
    await page.getByRole('button', { name: 'Переключить навигацию' }).tap();
    const navigation = page.getByRole('dialog', { name: 'Навигация', exact: true });
    const actions = navigation.getByRole('button', { name: 'Действия со всеми пространствами', exact: true });
    await expect(actions).toHaveCSS('opacity', '1');
    await actions.tap();
    await page.getByRole('menuitem', { name: 'Создать пространство', exact: true }).tap();
    const form = page.getByRole('dialog', { name: 'Новое пространство', exact: true });
    await form.getByRole('textbox', { name: 'Название пространства' }).fill('Пространство в компактном окне');
    await form.getByRole('button', { name: 'Создать пространство', exact: true }).tap();
    await expect(navigation).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Пространство в компактном окне', exact: true })).toBeVisible();
  });

  test('the count and actions remain separately available', async ({ page }) => {
    await page.goto('/?preview=1#/spaces');
    const nav = page.getByRole('navigation', { name: 'Пространства', exact: true });
    await pinFromCatalogue(page, 'Проектный комитет');
    const button = nav.getByRole('button', { name: 'Пространство: Проектный комитет', exact: true });
    const item = button.locator('xpath=ancestor::li[1]');
    const badge = item.locator('[data-slot="sidebar-menu-badge"]');
    const actions = item.getByRole('button', { name: 'Действия пространства: Проектный комитет' });
    await expect(badge).toBeVisible();
    await expect(actions).toBeVisible();
    const [badgeBox, actionBox] = await Promise.all([badge.boundingBox(), actions.boundingBox()]);
    expect(badgeBox && actionBox).toBeTruthy();
    expect(badgeBox!.x + badgeBox!.width).toBeLessThanOrEqual(actionBox!.x);
    await actions.click();
    await expect(page.getByRole('menuitem', { name: 'Управление папками' })).toBeVisible();
  });
});

for (const mode of ['/', '/?preview=1']) {
  test(`pinned shortcut survives reload and can be removed from its menu in ${mode}`, async ({ page }) => {
    await page.goto(`${mode}#/spaces`);
    const nav = page.getByRole('navigation', { name: 'Пространства', exact: true });
    const catalogue = nav.getByRole('button', { name: 'Все пространства', exact: true });
    const pinned = nav.getByRole('button', { name: 'Пространство: Проектный комитет', exact: true });
    await expect(nav.getByRole('listitem')).toHaveCount(2);
    await expect(nav.getByRole('listitem').first()).toContainText('Личное');
    await pinFromCatalogue(page, 'Проектный комитет');
    await page.reload();
    await expect(nav.getByText('Закреплённые', { exact: true })).toBeVisible();
    await pinned.click();
    await expect(pinned).toHaveAttribute('aria-current', 'page');
    await pinned.hover();
    await nav.getByRole('button', {name: 'Действия пространства: Проектный комитет'}).click();
    await page.getByRole('menuitem', {name:'Открепить', exact:true}).press('Enter');
    await expect(catalogue).toBeFocused();
    await expect(nav.getByText('Закреплённые', { exact: true })).toHaveCount(0);
    await expect(catalogue).toHaveAttribute('aria-current', 'location');
    await expect(page.getByRole('heading', {name:'Проектный комитет', exact:true})).toBeVisible();
    await page.getByRole('navigation', {name:'Навигация страницы'}).getByRole('button', {name:'Все пространства'}).click();
    await page.reload();
    await expect(pinned).toHaveCount(0);
    await expect(page.getByRole('button', {name:'Открыть пространство: Проектный комитет'})).toBeVisible();
  });
}
