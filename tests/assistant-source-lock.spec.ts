import { expect, test } from '@playwright/test';

// Preview keeps these changes in the isolated browser context's memory.
test('a new dialog can choose its sources until its first question', async ({ page }) => {
  await page.goto('/?preview=1#/assistant/dialog-draft');
  const sourcesButton = page.getByRole('button', { name: /^Источники ответа:/ });
  await expect(page.locator('.assistant-composer').getByRole('button', { name: /^Источники ответа:/ })).toBeVisible();
  await sourcesButton.click();
  const picker = page.getByRole('dialog', { name: 'Источники ответа' });
  await picker.getByRole('button', { name: 'Снять выбор со всех' }).click();
  await picker.getByRole('checkbox', { name: /Проектный комитет/ }).check();
  await picker.getByRole('button', { name: 'Применить', exact: true }).click();
  await expect(sourcesButton).toHaveAccessibleName('Источники ответа: Проектный комитет');
  await page.getByRole('button', { name: 'Отправить вопрос' }).click();
  await expect(page.locator('.assistant-turn')).toHaveCount(1);
  await sourcesButton.click();
  await expect(picker).toContainText('Источники закреплены за диалогом');
  await expect(picker.getByRole('checkbox')).toHaveCount(0);
  await expect(picker.getByRole('button', { name: 'Применить' })).toHaveCount(0);
  await expect(picker.getByRole('list', { name: 'Выбранные источники' })).toContainText('Проектный комитет');
});

test('composer tools prepare the next question without replacing its source selection', async ({ page }) => {
  await page.goto('/?preview=1#/assistant/dialog-decisions');
  const composer = page.locator('.assistant-composer');
  await composer.getByRole('button', { name: 'Навык: Навык не выбран' }).click();
  await page.getByRole('menuitem', { name: 'Принятые решения' }).click();
  await expect(composer.getByRole('button', { name: 'Навык: Принятые решения' })).toBeVisible();
  await composer.getByRole('button', { name: 'Модель: Модель Тезиса' }).click();
  await page.getByRole('dialog', { name: 'Модель Тезиса' }).getByRole('button', { name: 'Готово' }).click();
  await composer.getByRole('button', { name: 'Голосовой ввод' }).click();
  await page.getByRole('button', { name: 'Вставить пример' }).click();
  const question = composer.getByRole('textbox', { name: 'Вопрос Ассистенту' });
  await expect(question).toHaveValue('Какие следующие шаги обсудили?');

  const fileChooser = page.waitForEvent('filechooser');
  await composer.getByRole('button', { name: 'Прикрепить текстовый файл' }).click();
  await (await fileChooser).setFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('Приложенный комментарий из файла.') });
  await expect(composer.getByText('notes.txt')).toBeVisible();
  await question.press('Enter');
  await expect(composer.getByText('notes.txt')).toHaveCount(0);
  await expect(page.getByText('Приложенный комментарий из файла.')).toBeVisible();
  await expect(composer.getByRole('button', { name: 'Источники ответа: Проектный комитет' })).toBeVisible();
});

test('an existing conversation allows viewing sources and opening the cited record', async ({ page }) => {
  await page.goto('/?preview=1#/assistant/dialog-decisions');
  await page.getByRole('button', { name: 'Источники ответа: Проектный комитет' }).click();
  const picker = page.getByRole('dialog', { name: 'Источники ответа' });
  await expect(picker).toContainText('Чтобы выбрать другие, начните новый диалог.');
  await expect(picker.getByRole('checkbox')).toHaveCount(0);
  await picker.getByRole('button', { name: 'Готово' }).click();
  await page.getByRole('button', { name: /Открыть резюме записи «Проектный комитет»/ }).click();
  await expect(page).toHaveURL(/#\/records\/project-committee\/summary/);
});

test('the composer keeps a multiline draft and supports keyboard submission and stopping', async ({ page }) => {
  await page.goto('/?preview=1#/assistant/dialog-draft');
  const question = page.getByRole('textbox', { name: 'Вопрос Ассистенту' });
  const submit = page.getByRole('button', { name: 'Отправить вопрос' });
  await expect(question).toHaveValue('Какие вопросы остались открытыми?');
  await question.fill('Какие решения приняты?');
  await question.press('End');
  await question.press('Shift+Enter');
  await expect(question).toHaveValue('Какие решения приняты?\n');
  await expect(page.getByTestId('question-bubble')).toHaveCount(0);
  await question.pressSequentially('Что дальше?');
  const submitBox = (await submit.boundingBox())!;
  await question.press('Enter');
  await expect(page.getByTestId('question-bubble')).toHaveText('Какие решения приняты? Что дальше?');
  await expect(question).toHaveValue('');
  const pendingMarker = page.getByRole('status').filter({ hasText: 'Готовим ответ…' });
  await expect(pendingMarker.locator('[data-slot="marker-content"]')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Остановить/ })).toHaveCount(1);
  await question.fill('Следующий вопрос');
  await expect(submit).toHaveCount(0);
  const stop = page.locator('.assistant-composer').getByRole('button', { name: 'Остановить ответ', exact: true });
  const stopBox = (await stop.boundingBox())!;
  expect(stopBox.x).toBeCloseTo(submitBox.x, 0);
  expect(stopBox.width).toBeCloseTo(submitBox.width, 0);
  await question.press('Enter');
  await expect(page.getByTestId('question-bubble')).toHaveCount(1);
  await stop.click();
  await expect(page.getByText('Ответ остановлен. Вопрос и источники сохранены.')).toBeVisible();
  await expect(question).toHaveValue('Следующий вопрос');
  await expect(question).toBeFocused();
  await expect(stop).toHaveCount(0);
  await expect(pendingMarker).toHaveCount(0);
  await expect(submit).toBeEnabled();
});
