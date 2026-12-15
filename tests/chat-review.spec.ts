import { test, expect, routeBuiltPreview } from './chat-preview-test.ts';
import { reviewChat } from '@vini-ds/agent/chat-review';
import { writeFile } from 'node:fs/promises';

const replyText = 'Проверка пройдена.\n\n- Первый пункт\n- Второй пункт';
const question = 'Сколько длится пилот?';

test('installed VINi chat matches the built Assistant previews', async ({ browser, baseURL }, testInfo) => {
  test.setTimeout(120_000);
  const targets = [
    { name: 'Общий Ассистент', path: '/assistant/dialog-draft', recordIds: ['team-sync', 'supplier-deadline'] },
    { name: 'Ассистент записи', path: '/records/team-sync/assistant?area=project', recordIds: ['team-sync'] },
  ].map(({ name, path, recordIds }) => ({
    name,
    historyName: /^История диалогов(?: по записи)?:/,
    composerName: 'Вопрос Ассистенту',
    question,
    async open({ page, theme }) {
      await routeBuiltPreview(page.context());
      await page.addInitScript(appearance => {
        localStorage.setItem('thesis-vini-home-appearance-v1', JSON.stringify(appearance));
      }, { theme, language: 'ru', colorway: 'orange', presetBrandMain: false });
      await page.addInitScript(({ replyText, recordIds }) => {
        const fetchOriginal = window.fetch.bind(window);
        const payloads: unknown[] = [];
        let releaseFragment: (() => void) | undefined;
        Object.assign(window, { chatPilot: { payloads, advance: () => releaseFragment?.() } });
        window.fetch = (input, init) => {
          if (input !== '/api/thesis-assistant/answer') return fetchOriginal(input, init);
          const body = JSON.parse(String(init?.body));
          if (body.question !== 'Проверка остановки') return fetchOriginal(input, init);
          payloads.push(body);
          if (payloads.length === 2) return Promise.resolve(new Response(JSON.stringify({ error: 'Контрольный отказ API.' }), { status: 502 }));
          const encoder = new TextEncoder();
          const stream = new ReadableStream({
            start(controller) {
              const send = (event: unknown) => controller.enqueue(encoder.encode(JSON.stringify(event) + '\n'));
              if (payloads.length > 2) {
                send({ type: 'delta', text: replyText });
                send({ type: 'done', recordIds });
                controller.close();
                return;
              }
              releaseFragment = () => send({ type: 'delta', text: 'Первый фрагмент' });
              init?.signal?.addEventListener('abort', () => {
                releaseFragment = undefined;
                controller.error(new DOMException('Aborted', 'AbortError'));
              }, { once: true });
            },
          });
          return Promise.resolve(new Response(stream, { headers: { 'Content-Type': 'application/x-ndjson' } }));
        };
      }, { replyText, recordIds });
      await page.route('**/api/thesis-assistant/status', route => route.fulfill({ json: { live: true, configured: true } }));
      await page.route('**/api/thesis-assistant/answer', route => route.fulfill({
        contentType: 'application/x-ndjson',
        body: [
          { type: 'delta', text: replyText },
          { type: 'done', recordIds },
        ].map(event => JSON.stringify(event) + '\n').join(''),
      }));
      await page.goto(new URL('/?preview=1#' + path, baseURL).href);
      await expect(page.getByRole('button', { name: 'Модель: GPT-6.2 Sol' })).toBeVisible();
      // The standalone chat focuses its composer on the next animation frame.
      if (path.startsWith('/assistant/')) {
        await expect(page.getByRole('textbox', { name: 'Вопрос Ассистенту' })).toBeFocused();
      }
    },
    scenarios: [{
      action: 'Read the displayed sources',
      async run({ page, record }) {
        const turn = page.locator('.assistant-turn').last();
        await expect(turn.getByTestId('assistant-answer').locator('p')).toHaveText('Проверка пройдена.');
        if (recordIds.length === 1) {
          const pinnedSource = page.getByRole('button', { name: 'Источники ответа: Синхронизация команды' });
          record('Check pinned source and stable reply', { pinned: true, repeated: 0 }, {
            pinned: await pinnedSource.isVisible(), repeated: await turn.locator('[data-source-record-id]').count(),
          });
        } else {
          const toggle = turn.getByRole('button', { name: '2 источника' });
          await toggle.click();
          const sourceList = turn.getByRole('list', { name: 'Источники ответа' });
          await expect(sourceList).toBeVisible();
          const source = sourceList.locator('[data-source-record-id]').last();
          const viewport = page.getByRole('region', { name: 'Сообщения диалога' });
          await source.scrollIntoViewIfNeeded();
          const before = await viewport.evaluate(el => el.scrollTop);
          await source.press('Enter');
          await expect(page).toHaveURL(/#\/records\/supplier-deadline\//u);
          await page.getByRole('button', { name: 'Назад', exact: true }).click();
          await expect(source).toBeFocused();
          const after = await viewport.evaluate(el => el.scrollTop);
          record('Open a cited record and return', { opened: true, focus: true, disclosure: 'true', samePosition: true }, {
            opened: true, focus: await source.evaluate(el => el === document.activeElement),
            disclosure: await toggle.getAttribute('aria-expanded'), samePosition: Math.abs(before - after) <= 1,
          });
        }
      },
    }, {
      action: 'Wait, stop after the first fragment and retry with the same source snapshots',
      async run({ page, composer, record }) {
        const field = composer();
        await field.fill('Проверка остановки');
        await field.press('Enter');
        const turn = page.locator('.assistant-turn').last();
        const waiting = turn.getByRole('status').filter({ hasText: 'Готовим ответ…' });
        await expect(waiting).toBeVisible();
        const shimmer = await waiting.locator('[data-slot="marker-content"]').evaluate(el => Boolean(el.className.match(/shimmer/i)));
        record('Wait before first fragment', { marker: true, shimmer: true, stop: true }, {
          marker: await waiting.isVisible(), shimmer,
          stop: await page.getByRole('button', { name: 'Остановить ответ' }).isVisible(),
        });
        await expect.poll(() => page.evaluate(() => Reflect.get(window, 'chatPilot').payloads.length)).toBe(1);
        await page.evaluate(() => Reflect.get(window, 'chatPilot').advance());
        await expect(turn.getByTestId('assistant-answer')).toHaveText('Первый фрагмент');
        await field.fill('Следующий черновик');
        await page.getByRole('button', { name: 'Остановить ответ' }).click();
        await expect(turn.getByText('Ответ остановлен.', { exact: false })).toBeVisible();
        record('Retain partial reply and draft after stop', { reply: 'Первый фрагмент', draft: 'Следующий черновик' }, {
          reply: await turn.getByTestId('assistant-answer').innerText(), draft: await field.inputValue(),
        });
        await turn.getByRole('button', { name: 'Повторить запрос' }).click();
        await expect(turn.getByRole('alert')).toContainText('Контрольный отказ API.');
        await turn.getByRole('button', { name: 'Повторить запрос' }).click();
        await expect(turn.getByTestId('assistant-answer').locator('p')).toHaveText('Проверка пройдена.');
        const payloads = await page.evaluate(() => Reflect.get(window, 'chatPilot').payloads);
        record('Retry the same question and source snapshots after error', { attempts: 3, same: true, draft: 'Следующий черновик' }, {
          attempts: payloads.length,
          same: payloads.every(payload => JSON.stringify(payload) === JSON.stringify(payloads[0])),
          draft: await field.inputValue(),
        });
      },
    }, {
      action: 'Use slash, source mention, attachment and dictation without sending a new question',
      async run({ page, composer, record }) {
        const field = composer();
        const turns = page.locator('.assistant-turn');
        const count = await turns.count();
        await field.fill('/');
        const skill = page.getByRole('listbox', { name: 'Навыки' }).getByRole('option', { name: 'Принятые решения' });
        await skill.click();
        await field.fill('Сверь @Синхронизация');
        await page.getByRole('listbox', { name: 'Записи в контексте' })
          .getByRole('option', { name: 'Синхронизация команды', exact: true }).click();
        const withMention = await field.inputValue();
        await page.locator('.assistant-composer input[type="file"]').setInputFiles({
          name: 'pilot.txt', mimeType: 'text/plain', buffer: Buffer.from('Контрольное приложение.'),
        });
        await expect(page.locator('.assistant-composer').getByText('pilot.txt')).toBeVisible();
        const context = recordIds.length === 1
          ? await page.getByRole('button', { name: 'Источники ответа: Синхронизация команды' }).isVisible()
          : await page.getByRole('button', { name: /^Источники ответа:/ }).isVisible();
        record('Keep the draft and source context after using composer tools', { skill: true, mention: true, attached: true, source: true, turns: count }, {
          skill: await page.getByRole('button', { name: 'Навык: Принятые решения' }).isVisible(),
          mention: withMention.includes('«Синхронизация команды»'),
          attached: await page.locator('.assistant-composer').getByText('pilot.txt').isVisible(),
          source: context, turns: await turns.count(),
        });
        await page.route('**/api/thesis-assistant/status', route => route.fulfill({ json: { live: false, configured: false } }));
        try {
          await page.reload();
          await field.fill('Черновик перед диктовкой');
          await page.getByRole('button', { name: 'Голосовой ввод' }).click();
          await expect(page.getByRole('timer')).toBeVisible();
          await page.getByRole('button', { name: 'Отменить диктовку' }).click();
          await expect(page.locator('[data-recording]')).toHaveCount(0);
          await expect(field).toBeFocused({ timeout: 1000 }).catch(() => {});
          record('Cancel demo dictation and retain the draft', { draft: 'Черновик перед диктовкой', focused: true }, {
            draft: await field.inputValue(), focused: await field.evaluate(el => el === document.activeElement),
          }, {
            focus: await page.evaluate(() => ({
              tag: document.activeElement?.tagName,
              label: document.activeElement?.getAttribute('aria-label'),
            })),
          });
        } finally {
          // reviewChat closes this context as soon as its final scenario returns.
          await page.context().unrouteAll({ behavior: 'wait' });
        }
      },
    }],
  }));
  const report = await reviewChat({ browser, projectRoot: process.cwd(), targets });
  await writeFile(testInfo.outputPath('chat-review.json'), JSON.stringify(report, null, 2) + '\n');
  await testInfo.attach('chat-review.json', { body: JSON.stringify(report, null, 2), contentType: 'application/json' });
  expect(report.results.filter(entry => entry.outcome === 'failed')).toEqual([]);
  expect(report.passed).toBe(true);
});
