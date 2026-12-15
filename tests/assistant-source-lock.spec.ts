import { expect, test } from './chat-preview-test.ts';

// Preview keeps these changes in the isolated browser context's memory.
test.beforeEach(async ({ page }) => {
  await page.route('**/api/thesis-assistant/status', route => route.fulfill({ json: { live: false, configured: false } }));
});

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
  await page.getByRole('textbox', { name: 'Вопрос Ассистенту' }).fill('Какие вопросы остались открытыми?');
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
  await page.getByRole('menuitem', { name: 'Модель Тезиса', exact: true }).click();
  await composer.getByRole('button', { name: 'Голосовой ввод' }).click();
  await expect(composer.getByRole('timer')).toBeVisible();
  await composer.getByRole('button', { name: 'Завершить диктовку', exact: true }).first().click();
  await composer.getByRole('button', { name: 'Вставить пример', exact: true }).click();
  const question = composer.getByRole('textbox', { name: 'Вопрос Ассистенту' });
  await expect(question).toHaveValue('Какие следующие шаги обсудили?');

  const fileChooser = page.waitForEvent('filechooser');
  await composer.getByRole('button', { name: 'Прикрепить текстовый файл' }).click();
  await (await fileChooser).setFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('Приложенный комментарий из файла.') });
  await expect(composer.getByText('notes.txt')).toBeVisible();
  await question.press('Enter');
  await expect(composer.getByText('notes.txt')).toHaveCount(0);
  await expect(page.getByText('Приложенный комментарий из файла.')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Ваш вопрос' }).last().getByText('notes.txt')).toBeVisible();
  await expect(composer.getByRole('button', { name: 'Источники ответа: Проектный комитет' })).toBeVisible();
});

test('slash skills and source mentions compose a question without sending early', async ({ page }) => {
  await page.goto('/?preview=1#/assistant/dialog-draft');
  const composer = page.locator('.assistant-composer');
  const question = composer.getByRole('textbox', { name: 'Вопрос Ассистенту' });
  await question.fill('');
  await question.pressSequentially('/');
  const skills = composer.getByRole('listbox', { name: 'Навыки' });
  await expect(skills.getByRole('option')).toHaveCount(3);
  const submit = composer.getByRole('button', { name: 'Отправить вопрос' });
  await expect(submit).toBeDisabled();
  await question.blur();
  await expect(skills).toHaveCount(0);
  await question.focus();
  await expect(skills).toBeVisible();
  await question.press('Escape');
  await expect(skills).toHaveCount(0);
  await question.press('Enter');
  await expect(question).toHaveValue('/');
  await question.press('Backspace');
  await question.pressSequentially('/');
  await question.press('ArrowDown');
  await question.press('Enter');
  await expect(composer.getByRole('button', { name: 'Навык: Принятые решения' })).toBeVisible();
  await expect(question).toHaveValue('');
  await expect(page.getByTestId('question-bubble')).toHaveCount(0);

  await question.fill('@Несуществующая запись');
  await expect(composer.getByText('Записи не найдены')).toBeVisible();
  await question.press('Enter');
  await expect(page.getByTestId('question-bubble')).toHaveCount(0);
  await question.fill('Что решили на @Проектный');
  const records = composer.getByRole('listbox', { name: 'Записи в контексте' });
  await records.getByRole('option', { name: 'Проектный комитет', exact: true }).click();
  await expect(question).toHaveValue('Что решили на «Проектный комитет» ');
  await expect(composer.getByRole('button', { name: 'Источники ответа: Проектный комитет' })).toBeVisible();
  await expect(page.getByTestId('question-bubble')).toHaveCount(0);
});

for (const [assistant, path] of [
  ['global', '/assistant/dialog-draft'],
  ['record', '/records/customer-interview/assistant?area=pilot'],
] as const) {
  test(`${assistant} Assistant keeps the visible part of a stopped answer`, async ({ page }) => {
    await page.clock.install();
    await page.goto(`/?preview=1#${path}`);
    const question = page.getByRole('textbox', { name: 'Вопрос Ассистенту' });
    await question.fill('Какие решения приняты и какие следующие шаги?');
    await question.press('Enter');
    const turn = page.locator('.assistant-turn').last();
    const answer = turn.getByTestId('assistant-answer');
    const stop = page.getByRole('button', { name: 'Остановить ответ' });
    await expect(turn.getByText('Готовим ответ…')).toBeVisible();
    await page.clock.runFor(1150);
    await expect(answer).toBeVisible();
    const first = (await answer.textContent())!;
    await question.fill('Следующий вопрос');
    await page.clock.runFor(550);
    await expect.poll(async () => (await answer.textContent())!.length).toBeGreaterThan(first.length);
    const visible = await stop.evaluate(button => {
      const text = document.querySelector('.assistant-turn:last-child [data-testid="assistant-answer"]')?.textContent;
      (button as HTMLButtonElement).click();
      return text;
    });
    expect(visible).toBeTruthy();
    await expect(turn.getByText('Ответ остановлен. Вопрос и источники сохранены.')).toBeVisible();
    expect(await answer.textContent()).toBe(visible);
    await page.clock.runFor(3500);
    expect(await answer.textContent()).toBe(visible);
    await expect(question).toHaveValue('Следующий вопрос');

    await turn.getByRole('button', { name: 'Повторить запрос' }).click();
    await expect(turn.getByText('Готовим ответ…')).toBeVisible();
    await page.clock.runFor(2500);
    await expect.poll(async () => (await answer.textContent())!.length).toBeGreaterThan(visible!.length);
    await expect(stop).toHaveCount(0);
    await expect(page.locator('.assistant-turn')).toHaveCount(1);
    await expect(question).toHaveValue('Следующий вопрос');
  });
}

test('the record chat accepts pasted text as an attachment and retries the same request', async ({ page }) => {
  await page.goto('/?preview=1#/records/project-committee/assistant');
  const chat = page.getByTestId('record-assistant');
  const composer = chat.locator('.assistant-composer');
  const question = composer.getByRole('textbox', { name: 'Вопрос Ассистенту' });
  await question.fill('Мой черновик');
  await composer.getByRole('button', { name: 'Голосовой ввод' }).click();
  await expect(composer.getByRole('timer')).toBeVisible();
  await composer.getByRole('button', { name: 'Отменить диктовку' }).press('Escape');
  await expect(question).toHaveValue('Мой черновик');
  await expect(question).toBeFocused();
  await question.fill('');
  await question.evaluate(field => {
    const data = new DataTransfer();
    data.setData('text/plain', 'Текст приложения. '.repeat(80));
    field.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }));
  });
  await expect(composer.getByText('Вставленный текст.txt')).toBeVisible();
  const submit = composer.getByRole('button', { name: 'Отправить вопрос' });
  await submit.click();
  const lastTurn = chat.locator('.assistant-turn').last();
  await expect(lastTurn.getByText('Вставленный текст.txt')).toBeVisible();
  await expect(lastTurn.getByText('Фрагменты приложенных текстов:')).toBeVisible();
  const turnCount = await chat.locator('.assistant-turn').count();
  const retryAction = lastTurn.getByRole('button', { name: 'Повторить ответ' });
  // The text starts streaming before the first answer is complete.
  await expect(retryAction).toBeEnabled();
  // Hold the 650 ms preparation state even on a busy machine.
  const retryTime = Date.now();
  await page.clock.setFixedTime(new Date(retryTime));
  await retryAction.click();
  await expect(lastTurn.getByText('Готовим ответ…')).toBeVisible();
  await expect(chat.locator('.assistant-turn')).toHaveCount(turnCount);
  await page.clock.setFixedTime(new Date(retryTime + 2500));
  await expect(lastTurn.getByText('Фрагменты приложенных текстов:')).toBeVisible();
});

test('a pinned source stays in the composer and shows a notice under the answer after the material changes', async ({ page }) => {
  await page.clock.install();
  await page.goto('/?preview=1#/assistant/dialog-decisions');
  const answer = page.locator('[data-turn-id="turn-decisions"]');
  await expect(answer.locator('[data-source-record-id]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Источники ответа: Проектный комитет' }).click();
  const picker = page.getByRole('dialog', { name: 'Источники ответа' });
  await expect(picker).toContainText('Чтобы выбрать другие, начните новый диалог.');
  await expect(picker.getByRole('checkbox')).toHaveCount(0);
  await picker.getByRole('button', { name: 'Открыть запись' }).click();
  await expect(page).toHaveURL(/#\/records\/project-committee\/summary/);
  await page.getByRole('tab', { name: /^Транскрипция:/ }).click();
  await page.locator('.transcript-segment').first().hover();
  await page.getByRole('button', { name: 'Редактировать реплику 00:00' }).click();
  await page.getByRole('textbox', { name: 'Текст реплики' }).fill('Уточнение для новой версии материала.');
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await page.getByRole('button', { name: 'Действия', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Пересоздать резюме', exact: true }).click();
  await page.getByRole('dialog', { name: 'Пересоздать резюме?' }).getByRole('button', { name: 'Пересоздать резюме', exact: true }).click();
  await page.clock.runFor(6000);
  await page.getByRole('button', { name: 'Назад', exact: true }).click();
  await expect(page).toHaveURL(/#\/assistant\/dialog-decisions$/);
  await expect(answer.locator('[data-source-record-id="project-committee"]')).toContainText('Материал изменён · версия ответа 1');
  await expect(answer.locator('.answer-source-title')).toHaveCount(0);
});

test('the composer keeps a multiline draft and supports keyboard submission and stopping', async ({ page }) => {
  await page.goto('/?preview=1#/assistant/dialog-draft');
  const question = page.getByRole('textbox', { name: 'Вопрос Ассистенту' });
  const submit = page.getByRole('button', { name: 'Отправить вопрос' });
  await expect(question).toHaveValue('');
  await expect(submit).toBeDisabled();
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

test('the record composer keeps its source and draft when Escape stops an answer', async ({ page }) => {
  await page.goto('/?preview=1#/records/project-committee/assistant');
  const chat = page.getByTestId('record-assistant');
  const question = chat.getByRole('textbox', { name: 'Вопрос Ассистенту' });
  const sources = chat.getByRole('button', { name: 'Источники ответа: Проектный комитет' });
  const submit = chat.getByRole('button', { name: 'Отправить вопрос' });
  const stop = chat.getByRole('button', { name: 'Остановить ответ' });
  const switcher = page.getByRole('button', { name: /^История диалогов по записи:/ });
  const history = page.getByRole('menu', { name: /^История диалогов по записи:/ });
  const newDialog = history.getByRole('menuitem', { name: 'Новый диалог', exact: true });

  await switcher.click();
  await expect(newDialog).toBeEnabled();
  await expect(history.getByRole('menuitemradio', { checked: true })).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(history).toBeHidden();
  await expect(switcher).toBeFocused();

  await sources.click();
  const picker = page.getByRole('dialog', { name: 'Источники ответа' });
  await expect(picker.getByRole('checkbox')).toHaveCount(0);
  await expect(picker.getByRole('list', { name: 'Выбранные источники' })).toContainText('Проектный комитет');
  await picker.getByRole('button', { name: 'Готово' }).click();

  await question.fill('Какие решения приняты?');
  await question.press('End');
  await question.press('Shift+Enter');
  await expect(question).toHaveValue('Какие решения приняты?\n');
  await page.keyboard.insertText('Что дальше?');
  await expect(question).toHaveValue('Какие решения приняты?\nЧто дальше?');
  const sentQuestion = chat.getByTestId('question-bubble').filter({ hasText: 'Что дальше?' });
  await expect(sentQuestion).toHaveCount(0);
  await page.clock.setFixedTime(new Date());
  await question.press('Enter');
  await expect(sentQuestion).toHaveText('Какие решения приняты? Что дальше?');
  await expect(chat.getByRole('status').filter({ hasText: 'Готовим ответ…' })).toBeVisible();
  await expect(stop).toBeVisible();
  await expect(submit).toHaveCount(0);

  await question.fill('Следующий вопрос по записи');
  await question.press('Escape');
  await expect(chat.getByText('Ответ остановлен. Вопрос и источники сохранены.')).toBeVisible();
  await expect(stop).toHaveCount(0);
  await expect(question).toHaveValue('Следующий вопрос по записи');
  await expect(question).toBeFocused();
  await expect(submit).toBeEnabled();
  await expect(sources).toBeVisible();
  await expect(page).toHaveURL(/#\/records\/project-committee\/assistant/);

  await switcher.click();
  await newDialog.click();
  await expect(question).toHaveValue('');
  await switcher.click();
  await expect(newDialog).toBeDisabled();
  await expect(newDialog).toHaveAccessibleDescription('Сначала начните текущий диалог');
  await history.getByRole('menuitemradio', { name: /^Что решили на проектном комитете\?/ }).click();
  await expect(history).toBeHidden();
  await expect(question).toHaveValue('Следующий вопрос по записи');
});
