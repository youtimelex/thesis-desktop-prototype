import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/api/thesis-assistant/status', route => route.fulfill({ json: { live: true, configured: true } }));
});

test('published preview unlocks both Assistants for the current page session', async ({ page, baseURL }) => {
  const frontend = 'https://thesis-desktop-demo.layero.app';
  const backend = 'https://thesis-desktop-demo.vercel.app/api/thesis-assistant';
  const code = 'assistant-api-test-code-123456';
  const cors = { 'access-control-allow-origin': frontend, 'access-control-allow-headers': 'authorization, content-type' };
  const sent: { question: string; sources: { recordId: string }[] }[] = [];
  await page.route(`${frontend}/**`, async route => {
    const { pathname, search } = new URL(route.request().url());
    await route.fulfill({ response: await route.fetch({ url: `${baseURL}${pathname}${search}` }) });
  });
  await page.route(`${backend}/**`, route => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const unlocked = request.headers().authorization === `Bearer ${code}`;
    if (request.url().endsWith('/status')) return route.fulfill({ headers: cors, json: { live: unlocked, accessRequired: true } });
    expect(unlocked).toBe(true);
    sent.push(request.postDataJSON());
    return route.fulfill({ headers: cors, contentType: 'application/x-ndjson', body: '{"type":"delta","text":"Ответ API."}\n{"type":"done","recordIds":["team-sync"]}\n' });
  });
  await page.goto(`${frontend}/?preview=1#/assistant/dialog-draft`);
  const question = page.getByRole('textbox', { name: 'Вопрос Ассистенту' });
  await question.fill('Сколько продлится пилот?');
  const menu = page.getByRole('button', { name: 'Модель: Модель Тезиса' });
  await menu.click();
  await page.getByRole('menuitem', { name: 'Подключить GPT-6.2 Sol' }).click();
  const form = page.getByRole('dialog', { name: 'Подключить GPT-6.2 Sol' });
  const password = form.getByLabel('Код доступа');
  await expect(password).toHaveAttribute('type', 'password');
  await password.fill('invalid-access-code-for-test');
  await password.press('Enter');
  await expect(form.getByRole('alert')).toHaveText('Код доступа не подошёл.');
  await password.fill(code);
  await password.press('Enter');
  await expect(form).toBeHidden();
  const model = page.getByRole('button', { name: 'Модель: GPT-6.2 Sol' });
  await expect(model).toBeVisible();
  await expect(question).toHaveValue('Сколько продлится пилот?');
  await question.press('Enter');
  await expect(page.getByTestId('assistant-answer').last()).toHaveText('Ответ API.');
  await page.evaluate(() => { location.hash = '/records/team-sync/assistant?area=project'; });
  await expect(model).toBeVisible();
  await question.fill('Какие договорённости в записи?');
  await question.press('Enter');
  await expect(page.getByTestId('assistant-answer').last()).toHaveText('Ответ API.');
  expect(sent).toHaveLength(2);
  expect(sent[1].sources).toEqual([expect.objectContaining({ recordId: 'team-sync' })]);
  await page.reload();
  await expect(menu).toBeVisible();
});

for (const [surface, path, width, theme] of [
  ['global', '/assistant/dialog-draft', 1280, 'dark'],
  ['record', '/records/team-sync/assistant?area=project', 740, 'light'],
] as const) {
  test(`${surface} Assistant shows a VINi error alert and retries the same question`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.addInitScript(appearance => {
      localStorage.setItem('thesis-vini-home-appearance-v1', JSON.stringify(appearance));
    }, { theme, language: 'ru', colorway: 'blue' });
    const error = 'Не удалось получить ответ от OpenAI. Попробуйте ещё раз.';
    const inputs: unknown[] = [];
    await page.route('**/api/thesis-assistant/answer', route => {
      inputs.push(route.request().postDataJSON());
      if (inputs.length === 1) return route.fulfill({ status: 502, json: { error } });
      return route.fulfill({
        contentType: 'application/x-ndjson',
        body: '{"type":"delta","text":"Ответ получен."}\n{"type":"done","recordIds":[]}\n',
      });
    });
    await page.goto(`/?preview=1#${path}`);
    await expect(page.getByRole('button', { name: 'Модель: GPT-6.2 Sol' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Сообщения диалога' })).toHaveAttribute('data-slot', 'scroll-area-viewport');
    const question = page.getByRole('textbox', { name: 'Вопрос Ассистенту' });
    await question.fill('Какие договорённости в записи?');
    await question.press('Enter');
    const alert = page.getByRole('group', { name: 'Ответ Ассистента' }).last().getByRole('alert');
    await expect(alert).toHaveAttribute('data-variant', 'destructive');
    await expect(alert.locator('[data-icon="alert"]')).toHaveAttribute('aria-hidden', 'true');
    await expect(alert.locator('[data-slot="alert-title"]')).toHaveText('Ошибка запроса');
    await expect(alert.locator('[data-slot="alert-description"]')).toContainText(error);
    await alert.locator('[data-slot="alert-action"]').getByRole('button', { name: 'Повторить запрос' }).click();
    await expect(alert).toHaveCount(0);
    await expect(page.getByTestId('assistant-answer').last()).toHaveText('Ответ получен.');
    await expect(question).toBeFocused();
    expect(inputs).toHaveLength(2);
    expect(inputs[1]).toEqual(inputs[0]);
  });
}

test('record reply streams, preserves the visible text on stop and retries the same snapshot', async ({ page }) => {
  await page.addInitScript(() => {
    const fetchOriginal = window.fetch.bind(window);
    const requests: { input: unknown; aborted: boolean }[] = [];
    Object.assign(window, { thesisTestRequests: requests });
    window.fetch = (input, init) => {
      if (input !== '/api/thesis-assistant/answer') return fetchOriginal(input, init);
      const request = { input: JSON.parse(String(init?.body)), aborted: false };
      requests.push(request);
      const encoder = new TextEncoder();
      const body = new ReadableStream({
        start(controller) {
          const event = (value: object) => controller.enqueue(encoder.encode(JSON.stringify(value) + '\n'));
          event({ type: 'delta', text: 'Пилот ' });
          if (requests.length > 1) {
            event({ type: 'delta', text: 'продлится две недели.' });
            event({ type: 'done', recordIds: ['team-sync'] });
            controller.close();
            return;
          }
          init?.signal?.addEventListener('abort', () => {
            request.aborted = true;
            controller.error(new DOMException('Aborted', 'AbortError'));
          }, { once: true });
        },
      });
      return Promise.resolve(new Response(body, { headers: { 'Content-Type': 'application/x-ndjson' } }));
    };
  });
  await page.goto('/?preview=1#/records/team-sync/assistant?area=project');
  await expect(page.getByRole('button', { name: 'Модель: GPT-6.2 Sol' })).toBeVisible();
  const question = page.getByRole('textbox', { name: 'Вопрос Ассистенту' });
  await question.fill('Сколько длится пилот?');
  await question.press('Enter');
  const turn = page.locator('.assistant-turn').last();
  await expect(turn.getByTestId('assistant-answer')).toHaveText('Пилот');
  await question.fill('Следующий вопрос');
  await page.getByRole('button', { name: 'Остановить ответ' }).click();
  await expect(turn.getByText('Ответ остановлен.', { exact: false })).toBeVisible();
  await expect(turn.getByTestId('assistant-answer')).toHaveText('Пилот');
  await expect(question).toHaveValue('Следующий вопрос');
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'thesisTestRequests')[0].aborted)).toBe(true);
  await turn.getByRole('button', { name: 'Повторить запрос' }).click();
  await expect(turn.getByTestId('assistant-answer')).toHaveText('Пилот продлится две недели.');
  const footer = turn.locator('[data-slot="message-footer"]');
  await expect(page.getByRole('button', { name: 'Источники ответа: Синхронизация команды' })).toContainText('Синхронизация команды');
  await expect(footer.locator('[data-source-record-id]')).toHaveCount(0);
  await expect(footer).not.toContainText('версия ответа');
  const inputs = await page.evaluate(() => Reflect.get(window, 'thesisTestRequests').map((request: { input: unknown }) => request.input));
  expect(inputs[0]).toEqual(inputs[1]);
  expect(inputs[0].sources).toHaveLength(1);
  expect(inputs[0].sources[0].text).toContain('двухнедельный пилот');
});

test('global reply sends only selected records and restores an expanded source list on return', async ({ page }) => {
  await page.setViewportSize({ width: 740, height: 850 });
  const questions: unknown[] = [];
  await page.route('**/api/thesis-assistant/answer', route => {
    questions.push(route.request().postDataJSON());
    return route.fulfill({ contentType: 'application/x-ndjson', body: [
      JSON.stringify({ type: 'delta', text: 'Пилот продлится две недели.' }),
      JSON.stringify({ type: 'done', recordIds: ['team-sync', 'supplier-deadline', 'architecture-review'] }),
    ].join('\n') + '\n' });
  });
  await page.goto('/?preview=1#/assistant/dialog-draft');
  await expect(page.getByRole('button', { name: 'Модель: GPT-6.2 Sol' })).toBeVisible();
  const sources = page.getByRole('button', { name: /^Источники ответа:/ });
  const dialog = page.getByRole('dialog', { name: 'Источники ответа' });
  const question = page.getByRole('textbox', { name: 'Вопрос Ассистенту' });
  await sources.click();
  await dialog.getByRole('button', { name: 'Снять выбор со всех' }).click();
  await dialog.getByRole('button', { name: 'Применить', exact: true }).click();
  await question.fill('Сколько длится пилот?');
  await question.press('Enter');
  await expect(page.getByRole('button', { name: 'Отправить вопрос' })).toBeDisabled();
  expect(questions).toHaveLength(0);
  await sources.click();
  await dialog.getByRole('checkbox', { name: /Синхронизация команды/ }).check();
  await dialog.getByRole('checkbox', { name: /Уточнение сроков поставки/ }).check();
  await dialog.getByRole('button', { name: 'Применить', exact: true }).click();
  await question.press('Enter');
  await expect(page.getByTestId('assistant-answer').last()).toHaveText('Пилот продлится две недели.');
  expect(questions).toEqual([expect.objectContaining({ sources: [
    expect.objectContaining({ recordId: 'team-sync' }),
    expect.objectContaining({ recordId: 'supplier-deadline' }),
  ] })]);
  const answerSources = page.getByRole('list', { name: 'Источники ответа' });
  const sourceCount = page.locator('[data-slot="message-footer"]').last().getByRole('button', { name: '2 источника' });
  await expect(sourceCount).toHaveAttribute('aria-expanded', 'false');
  await expect(answerSources).toHaveCount(0);
  const area = page.locator('.conversation-scroll-area');
  const viewport = area.getByRole('region', { name: 'Сообщения диалога' });
  const scrollbar = area.locator('[data-slot="scroll-area-scrollbar"][data-orientation="vertical"]');
  await expect(viewport).toHaveAttribute('data-slot', 'scroll-area-viewport');
  await area.evaluate(node => {
    const inner = node.querySelector('.conversation-inner')!;
    (node as HTMLElement).style.maxHeight = `${Math.ceil(inner.getBoundingClientRect().height) + 8}px`;
  });
  const layout = () => viewport.evaluate(node => {
    const { x, width } = node.querySelector('.conversation-inner')!.getBoundingClientRect();
    return { x, width, overflowing: node.scrollHeight > node.clientHeight };
  });
  const collapsed = await layout();
  expect(collapsed.overflowing).toBe(false);
  await expect(scrollbar).toBeHidden();
  await expect(viewport).toHaveAttribute('tabindex', '-1');
  await sourceCount.press('Space');
  await expect(sourceCount).toHaveAttribute('aria-expanded', 'true');
  await expect(answerSources).toContainText('Синхронизация команды');
  await expect(answerSources.getByRole('listitem')).toHaveCount(2);
  await expect(answerSources).not.toContainText('версия ответа');
  const expanded = await layout();
  expect(expanded.overflowing).toBe(true);
  expect(expanded.x).toBeCloseTo(collapsed.x, 1);
  expect(expanded.width).toBeCloseTo(collapsed.width, 1);
  await expect(scrollbar).toBeVisible();
  await expect(viewport).toHaveAttribute('tabindex', '0');
  await viewport.press('End');
  await expect.poll(() => viewport.evaluate(node => node.scrollTop)).toBeGreaterThan(0);
  await sourceCount.press('Space');
  await expect(scrollbar).toBeHidden();
  await expect(viewport).toHaveAttribute('tabindex', '-1');
  await sourceCount.press('Space');
  await expect(scrollbar).toBeVisible();
  const source = answerSources.getByRole('button', { name: 'Открыть резюме записи «Уточнение сроков поставки»' });
  await source.press('Enter');
  await expect(page).toHaveURL(/#\/records\/supplier-deadline\/summary/);
  await page.getByRole('button', { name: 'Назад', exact: true }).click();
  await expect(page).toHaveURL(/#\/assistant\/dialog-draft$/);
  await expect(sourceCount).toHaveAttribute('aria-expanded', 'true');
  await expect(source).toBeFocused();
});

for (const [surface, path] of [
  ['record', '/records/team-sync/assistant?area=project'],
  ['global', '/assistant/dialog-draft'],
]) {
  test(`${surface} Assistant shows the microphone samples and inserts speech into the draft`, async ({ page }) => {
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        const context = new AudioContext();
        await context.resume();
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        const destination = context.createMediaStreamDestination();
        gain.gain.value = 0.03;
        oscillator.connect(gain).connect(destination);
        oscillator.start();
        const track = destination.stream.getAudioTracks()[0];
        const stop = track.stop.bind(track);
        track.stop = () => {
          stop();
          if (context.state !== 'closed') {
            oscillator.stop();
            void context.close();
          }
        };
        Object.assign(window, { thesisTestTrack: track });
        return destination.stream;
      };
    });
    await page.route('**/api/thesis-assistant/transcribe', route => {
      expect(route.request().headers()['content-type']).toMatch(/^audio\//);
      expect(route.request().postDataBuffer()?.length).toBeGreaterThan(0);
      return route.fulfill({ json: { transcript: 'Сколько длится пилот?' } });
    });
    await page.goto(`/?preview=1#${path}`);
    await expect(page.getByRole('button', { name: 'Модель: GPT-6.2 Sol' })).toBeVisible();
    const composer = page.locator('.assistant-composer');
    const question = composer.getByRole('textbox', { name: 'Вопрос Ассистенту' });
    const turns = await page.locator('.assistant-turn').count();
    await question.fill('Уточните');
    await composer.getByRole('button', { name: 'Голосовой ввод' }).click();
    await expect(composer.getByRole('status').filter({ hasText: 'Записываем голос…' })).toHaveAttribute('data-visually-hidden', 'true');
    await expect(composer.getByRole('timer')).toHaveText(/0:01/);
    const bars = composer.locator('span[style*="--waveform-scale"]');
    await expect.poll(() => bars.evaluateAll(nodes => {
      const values = nodes.map(node => Number((node as HTMLElement).style.getPropertyValue('--waveform-scale')));
      return values.length === 64 && values[0] < 0.1 && values.at(-1)! > 0.45;
    })).toBe(true);
    await composer.getByRole('button', { name: 'Завершить диктовку', exact: true }).click();
    expect(await page.evaluate(() => Reflect.get(window, 'thesisTestTrack').readyState)).toBe('ended');
    await expect(question).toHaveValue('Уточните\nСколько длится пилот?');
    await expect(question).toBeFocused();
    await expect(composer.locator('[data-recording]')).toHaveCount(0);
    await expect(page.locator('.assistant-turn')).toHaveCount(turns);
  });
}

test('mic permission denial leaves the draft intact', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Denied', 'NotAllowedError'); };
  });
  await page.goto('/?preview=1#/assistant/dialog-draft');
  await expect(page.getByRole('button', { name: 'Модель: GPT-6.2 Sol' })).toBeVisible();
  const question = page.getByRole('textbox', { name: 'Вопрос Ассистенту' });
  await question.fill('Мой черновик');
  await page.getByRole('button', { name: 'Голосовой ввод' }).click();
  await expect(page.getByRole('alert')).toContainText('Доступ к микрофону отклонён');
  await expect(question).toHaveValue('Мой черновик');
});
