import { builtPreviewUrl, expect, test } from './chat-preview-test.ts';

test.beforeEach(async ({ page }) => {
  await page.route('**/api/thesis-assistant/status', route => route.fulfill({ json: { live: true, configured: true } }));
});

test('demo opens a separate Assistant preview without forwarding the local draft', async ({ page, context }) => {
  await context.route('**/api/thesis-assistant/status', route => route.fulfill({ json: { live: true } }));
  await page.goto('/#/assistant/dialog-draft');
  const draft = page.getByRole('textbox', { name: 'Вопрос Ассистенту' });
  await draft.fill('Только в локальном диалоге');
  await page.getByRole('button', { name: 'Модель: Демо-режим' }).click();
  const opened = context.waitForEvent('page');
  await page.getByRole('menuitem', { name: 'Открыть ИИ в новой вкладке' }).click();
  const preview = await opened;
  await expect(preview).toHaveURL('/?preview=1#/assistant/dialog-draft');
  await expect(preview.getByRole('button', { name: 'Модель: GPT-6.2 Sol' })).toBeVisible();
  await expect(preview.getByRole('textbox', { name: 'Вопрос Ассистенту' })).toHaveValue('');
  await expect(draft).toHaveValue('Только в локальном диалоге');
});

test('retrying an unavailable model keeps the draft', async ({ page }) => {
  await page.route('**/api/thesis-assistant/status', route => route.fulfill({ status: 503 }), { times: 1 });
  await page.goto('/?preview=1#/assistant/dialog-draft');
  const draft = page.getByRole('textbox', { name: 'Вопрос Ассистенту' });
  await draft.fill('Сколько длится пилот?');
  await page.getByRole('button', { name: 'Модель: Модель Тезиса' }).click();
  await page.getByRole('menuitem', { name: 'Повторить подключение' }).click();
  await expect(page.getByRole('button', { name: 'Модель: GPT-6.2 Sol' })).toBeVisible();
  await expect(draft).toHaveValue('Сколько длится пилот?');
});

test('published preview connects both Assistants without an access code and after reload', async ({ page }) => {
  const frontend = 'https://thesis-desktop-demo.layero.app';
  const backend = 'https://thesis-desktop-demo.vercel.app/api/thesis-assistant';
  const cors = { 'access-control-allow-origin': frontend, 'access-control-allow-headers': 'content-type' };
  const sent: { question: string; sources: { recordId: string }[] }[] = [];
  await page.route(`${frontend}/**`, async route => {
    await route.fulfill({ response: await route.fetch({ url: builtPreviewUrl(route.request().url()) }) });
  });
  await page.route(`${backend}/**`, route => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    expect(request.headers().authorization).toBeUndefined();
    if (request.url().endsWith('/status')) return route.fulfill({ headers: cors, json: { live: true } });
    sent.push(request.postDataJSON());
    return route.fulfill({ headers: cors, contentType: 'application/x-ndjson', body: '{"type":"delta","text":"Ответ API."}\n{"type":"done","recordIds":["team-sync"]}\n' });
  });
  await page.goto(`${frontend}/?preview=1#/assistant/dialog-draft`);
  const question = page.getByRole('textbox', { name: 'Вопрос Ассистенту' });
  await question.fill('Сколько продлится пилот?');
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
  await expect(model).toBeVisible();
  await page.unrouteAll({ behavior: 'wait' });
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

async function useTestMicrophone(page: import('@playwright/test').Page) {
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
      Object.assign(window, { thesisTestTrack: track, thesisTestGain: gain.gain });
      return destination.stream;
    };
  });
}

for (const [surface, path] of [
  ['record', '/records/team-sync/assistant?area=project'],
  ['global', '/assistant/dialog-draft'],
]) {
  test(`${surface} Assistant preserves the draft when dictation returns no speech and accepts a retry`, async ({ page }) => {
    await useTestMicrophone(page);
    let attempts = 0;
    await page.route('**/api/thesis-assistant/transcribe', route => ++attempts === 1
      ? route.fulfill({ status: 422, json: { error: 'Речь не распознана. Попробуйте ещё раз.' } })
      : route.fulfill({ json: { transcript: 'Что решили?' } }));
    await page.goto(`/?preview=1#${path}`);
    await expect(page.getByRole('button', { name: 'Модель: GPT-6.2 Sol' })).toBeVisible();
    const question = page.getByRole('textbox', { name: 'Вопрос Ассистенту' });
    const draft = surface === 'global' ? 'Мой вопрос' : '';
    await question.fill(draft);
    const dictate = async () => {
      await page.getByRole('button', { name: 'Голосовой ввод' }).click();
      await expect(page.locator('.assistant-composer').getByRole('timer')).toHaveText(/0:01/);
      await page.getByRole('button', { name: 'Завершить диктовку', exact: true }).click();
    };
    await dictate();
    await expect(page.getByText('Не удалось разобрать речь. Повторите диктовку.').first()).toBeVisible();
    await expect(page.locator('.conversation-panel').getByRole('alert')).toHaveCount(0);
    await expect(question).toHaveValue(draft);
    await expect(question).toBeFocused();
    await expect(page.getByText('Не удалось разобрать речь. Повторите диктовку.').first()).toBeHidden({ timeout: 6500 });
    await dictate();
    await expect(question).toHaveValue(draft ? draft + '\nЧто решили?' : 'Что решили?');
    expect(attempts).toBe(2);
  });

  test(`${surface} Assistant shows the microphone samples and inserts speech into the draft`, async ({ page }) => {
    await page.setViewportSize({ width: 1179, height: 934 });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await useTestMicrophone(page);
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
    const waveform = composer.locator('[data-slot="live-waveform"][data-state="active"]');
    await expect(waveform).toBeVisible();
    const bars = waveform.locator('[data-slot="waveform-bar"]');
    // A sine wave with a peak of 0.03 has RMS 0.03 / √2 and a normalized bar height of ~0.43.
    await expect.poll(() => bars.evaluateAll(nodes => {
      const values = nodes.map(node => Number((node as HTMLElement).style.getPropertyValue('--waveform-scale')));
      return values.length > 1 && values[0] < 0.1 && Math.abs(values.at(-1)! - 0.43) < 0.04;
    })).toBe(true);
    await page.evaluate(() => { Reflect.get(window, 'thesisTestGain').value = 0.2; });
    await expect.poll(() => bars.last().evaluate(node =>
      Number((node as HTMLElement).style.getPropertyValue('--waveform-scale')))).toBeGreaterThan(0.65);
    // Continuous input must eventually reach the left edge, including on wide composers.
    await expect.poll(() => waveform.evaluate(root => {
      const track = root.getBoundingClientRect();
      const visible = Array.from(root.querySelectorAll('[data-slot="waveform-bar"]'), bar => bar.getBoundingClientRect())
        .filter(bar => bar.left >= track.left && bar.right <= track.right);
      return visible.filter(bar => bar.height > track.height / 2).length / visible.length;
    }), { timeout: 20_000 }).toBe(1);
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
