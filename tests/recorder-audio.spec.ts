import { expect, test, type Page, type WebSocketRoute } from './acceptance-test.ts';
import { STORAGE_KEY } from '../src/model.ts';
import type { Recording } from '../src/types.ts';

const transcriptionRoute = '**/api/thesis-assistant/transcribe*';

test.beforeEach(async ({ page }) => {
  await page.route('**/api/thesis-assistant/status', route => route.fulfill({ json: { live: true } }));
  await page.route(transcriptionRoute, route => route.fulfill({
    status: 422, json: { error: 'Речь не распознана.' },
  }));
  await page.route('**/api/thesis-assistant/answer', route => route.abort());
});

async function useTestMicrophone(page: Page, denyOnce = false) {
  await page.addInitScript(deny => {
    let remainingDenials = deny ? 1 : 0;
    navigator.mediaDevices.getUserMedia = async () => {
      if (remainingDenials-- > 0) throw new DOMException('Denied', 'NotAllowedError');
      const context = new AudioContext();
      const source = context.createOscillator();
      const gain = context.createGain();
      const destination = context.createMediaStreamDestination();
      source.connect(gain).connect(destination);
      source.start();
      await context.resume();
      const track = destination.stream.getAudioTracks()[0];
      Object.defineProperty(track, 'label', { configurable: true, value: 'Default - Микрофон MacBook' });
      const stop = track.stop.bind(track);
      track.stop = () => { stop(); void context.close(); };
      Object.assign(window, { latestRecorderTrack: track, setRecorderTestGain: (value: number) => { gain.gain.value = value; } });
      return destination.stream;
    };
  }, denyOnce);
}

async function startFromHome(page: Page) {
  await page.goto('/?preview=1#/home');
  await page.getByRole('button', { name: 'Записать', exact: true }).click();
  await expect(page.getByTestId('recorder-page')).toBeVisible();
}

for (const mode of ['ordinary', 'disabled preview']) {
  test(`${mode} saves playable audio locally without promising or requesting transcription`, async ({ page }) => {
    const preview = mode === 'disabled preview';
    const calls: string[] = [];
    await page.route('**/api/**', route => {
      calls.push(new URL(route.request().url()).pathname);
      return route.fulfill({ json: { live: true, configured: false } });
    });
    await useTestMicrophone(page);
    // Both catalogues live in a fresh Playwright context, including the regular one.
    // Another tab opened before capture must not overwrite the new record.
    const other = preview ? null : await page.context().newPage();
    if (other) {
      await other.goto('/#/spaces');
      await expect(other.getByRole('table', { name: 'Пространства' })).toBeVisible();
      await page.bringToFront();
    }
    await page.goto(preview ? '/?preview=1#/records' : '/#/home');
    const action = page.getByRole('button', { name: 'Записать', exact: true });
    const hint = (preview ? 'Распознавание отключено на сервере' : 'Только аудио в браузере') + '. Личное · Без папки';
    await expect(action).toHaveAccessibleDescription(hint);
    await action.focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(page.getByRole('tooltip')).toHaveText(hint);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('tooltip')).toBeHidden();
    await expect(action).toBeFocused();
    await action.click();
    const recorder = page.getByTestId('recorder-page');
    await expect(recorder).toContainText(preview ? 'Распознавание речи отключено на сервере' : 'сохраняется только аудио');
    await expect(recorder.getByRole('timer')).toHaveText('00:01');
    await recorder.getByRole('button', { name: 'Пауза', exact: true }).click();
    await expect(recorder.getByRole('status')).toHaveText('Запись на паузе');
    await expect(recorder.getByRole('alert')).toHaveCount(0);
    await expect(recorder.getByRole('button', { name: 'Повторить' })).toHaveCount(0);
    await recorder.getByRole('button', { name: 'Завершить', exact: true }).click();
    const saved = page.getByRole('heading', { name: 'Аудиозапись сохранена' });
    await expect(saved).toBeVisible();
    await expect(page.getByText('Аудиозапись сохранена, готовим материалы')).toHaveCount(0);
    if (other) {
      await other.bringToFront();
      const table = other.getByRole('table', { name: 'Пространства' });
      await table.getByRole('button', { name: 'Действия пространства: Проектный комитет', exact: true }).click();
      await other.getByRole('menuitem', { name: 'Закрепить в боковой панели', exact: true }).click();
      const pinned = other.getByRole('button', { name: 'Пространство: Проектный комитет', exact: true });
      await expect(pinned).toBeVisible();
      await other.reload();
      await expect(pinned).toBeVisible();
      await other.close();
    }
    await page.reload();
    await expect(saved).toBeVisible();
    await expect(page.getByTestId('player-dock').getByRole('button', { name: 'Воспроизвести запись' })).toBeEnabled();
    await expect(page.getByRole('button', { name: /Повторить распознавание|Отправить запись/ })).toHaveCount(0);
    if (preview) expect(calls.length).toBeGreaterThan(0);
    expect(calls.filter(path => !preview || path !== '/api/thesis-assistant/status')).toEqual([]);
  });
}

test('a temporary status failure retries recognition from already recorded audio', async ({ page }) => {
  let available = false;
  await page.route('**/api/thesis-assistant/status', route => available
    ? route.fulfill({ json: { live: true } })
    : route.fulfill({ status: 503, json: {} }));
  await page.route(transcriptionRoute, route => route.fulfill({ json: { transcript: 'Записано до восстановления связи.' } }));
  await useTestMicrophone(page);
  await startFromHome(page);
  const recorder = page.getByTestId('recorder-page');
  await expect(recorder.getByRole('alert')).toContainText('Сервис распознавания временно недоступен');
  await expect(recorder.getByRole('timer')).toHaveText('00:01');
  await recorder.getByRole('button', { name: 'Пауза', exact: true }).click();
  await expect(recorder.getByRole('status')).toHaveText('Запись на паузе');
  available = true;
  await recorder.getByRole('button', { name: 'Повторить', exact: true }).click();
  await expect(recorder.getByRole('log')).toContainText('Записано до восстановления связи.');
  await expect(recorder.getByRole('alert')).toHaveCount(0);
});

test('live captions replace a partial with the completed phrase and fall back when the stream drops', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(() => {
    const steps: { text: string; opacity: number }[] = [];
    Reflect.set(window, 'recorderCaptionSteps', steps);
    new MutationObserver(() => {
      const caption = document.querySelector('.recorder-transcript-partial');
      const text = caption?.textContent;
      const latest = caption?.lastElementChild;
      if (text && latest && steps.at(-1)?.text !== text) {
        steps.push({ text, opacity: Number(getComputedStyle(latest).opacity) });
      }
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });
  await page.route('**/api/thesis-assistant/status', route => route.fulfill({
    json: { live: true, recorderRealtime: true },
  }));
  await page.route(transcriptionRoute, route => route.fulfill({ json: { transcript: 'Текст из сохранённого аудио.' } }));
  let completePhrase!: () => void;
  let addHistory!: () => void;
  let nextPhrase!: () => void;
  let disconnect!: () => Promise<void>;
  const partial = 'Обсуждаем пилот на следующей неделе';
  await page.routeWebSocket('**/api/thesis-assistant/recorder-realtime', socket => {
    let receivedAudio = false;
    socket.onMessage(message => {
      if (receivedAudio || typeof message === 'string') return;
      receivedAudio = true;
      socket.send(JSON.stringify({ type: 'delta', id: 'phrase', text: partial }));
    });
    socket.send(JSON.stringify({ type: 'ready' }));
    completePhrase = () => {
      socket.send(JSON.stringify({ type: 'committed', id: 'phrase' }));
      socket.send(JSON.stringify({ type: 'completed', id: 'phrase', text: 'Обсудили пилот.' }));
    };
    addHistory = () => {
      for (let index = 1; index <= 36; index++) {
        socket.send(JSON.stringify({ type: 'completed', id: `history-${index}`, text: `Фраза ${index}.` }));
      }
    };
    nextPhrase = () => socket.send(JSON.stringify({ type: 'delta', id: 'next', text: 'Новая строка.' }));
    disconnect = () => socket.close({ code: 1011 });
  });
  await useTestMicrophone(page);
  await startFromHome(page);
  const recorder = page.getByTestId('recorder-page');
  const transcript = recorder.getByRole('log');
  const caption = transcript.locator('.recorder-transcript-partial');
  await expect(caption).toHaveText(partial);
  const steps: { text: string; opacity: number }[] = await page.evaluate(() => Reflect.get(window, 'recorderCaptionSteps'));
  expect(steps.filter(step => step.opacity > 0 && step.opacity < 1).length).toBeGreaterThan(1);
  expect(steps.every(step => partial.startsWith(step.text))).toBe(true);
  await expect.poll(() => caption.evaluate(element => element.getAnimations({ subtree: true }).length)).toBe(0);
  await expect(recorder.getByRole('status')).toHaveText('Идёт запись');
  completePhrase();
  await expect(transcript.locator('p')).toHaveText(['Обсудили пилот.']);
  await expect(transcript.locator('.recorder-transcript-partial')).toHaveCount(0);

  const view = recorder.getByRole('region', { name: 'Текст записи' });
  const bottomGap = () => view.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop);
  addHistory();
  await expect(transcript.locator('p').last()).toHaveText('Фраза 36.');
  await expect.poll(bottomGap).toBeLessThanOrEqual(1);
  await view.hover();
  await page.mouse.wheel(0, -80);
  await expect.poll(bottomGap).toBeGreaterThan(4);
  await expect(view).toHaveAttribute('data-overflow-y-start', '');
  await expect(view).toHaveAttribute('data-overflow-y-end', '');
  const mask = await view.evaluate(el => getComputedStyle(el).maskImage);
  expect(mask).toMatch(/rgb\(0, 0, 0\) [\d.]+px\)$/);
  const readingPosition = await view.evaluate(el => el.scrollTop);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => { Reflect.get(window, 'recorderCaptionSteps').length = 0; });
  nextPhrase();
  await expect(transcript.locator('.recorder-transcript-partial')).toHaveText('Новая строка.');
  expect(await page.evaluate(() => Reflect.get(window, 'recorderCaptionSteps'))).toEqual([{ text: 'Новая строка.', opacity: 1 }]);
  expect(await view.evaluate(el => el.scrollTop)).toBe(readingPosition);
  await page.mouse.wheel(0, 1000);
  await expect.poll(bottomGap).toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 390, height: 570 });
  await expect.poll(bottomGap).toBeLessThanOrEqual(1);
  await expect(recorder.getByRole('button', { name: 'Завершить', exact: true })).toBeInViewport();
  await disconnect();
  await expect(transcript).toHaveText('Текст из сохранённого аудио.', { timeout: 10_000 });
  await expect(recorder.getByRole('status')).toHaveText('Идёт запись');
});

test('realtime session rotation queues audio and keeps earlier phrases in order', async ({ page }) => {
  await page.route('**/api/thesis-assistant/status', route => route.fulfill({
    json: { live: true, recorderRealtime: true },
  }));
  const sockets: WebSocketRoute[] = [];
  const received: number[] = [];
  const drained: number[] = [];
  await page.routeWebSocket('**/api/thesis-assistant/recorder-realtime', socket => {
    const index = sockets.length;
    sockets.push(socket);
    received.push(0);
    socket.onMessage(message => {
      if (typeof message !== 'string') received[index]++;
      else if (message === 'finish') drained.push(index);
    });
    if (index === 0) socket.send(JSON.stringify({ type: 'ready' }));
  });
  await useTestMicrophone(page);
  await startFromHome(page);
  const recorder = page.getByTestId('recorder-page');
  const transcript = recorder.getByRole('log');
  await expect.poll(() => received[0] ?? 0).toBeGreaterThan(0);
  expect(sockets).toHaveLength(1);
  sockets[0].send(JSON.stringify({ type: 'completed', id: 'first', text: 'Первая фраза.' }));
  await expect(transcript.locator('p')).toHaveText(['Первая фраза.']);

  sockets[0].send(JSON.stringify({ type: 'rotate' }));
  await expect.poll(() => sockets.length).toBe(2);
  await expect.poll(() => drained).toEqual([0]);
  // The microphone keeps delivering PCM while the replacement waits for its ready event.
  const elapsed = async () => (await recorder.getByRole('timer').innerText()).split(':')
    .reduce((seconds, value) => seconds * 60 + Number(value), 0);
  const waitingSince = await elapsed();
  await expect.poll(elapsed).toBeGreaterThanOrEqual(waitingSince + 2);
  expect(received[1]).toBe(0);
  await expect(transcript.locator('p')).toHaveText(['Первая фраза.']);
  sockets[1].send(JSON.stringify({ type: 'ready' }));
  await expect.poll(() => received[1]).toBeGreaterThan(1);
  sockets[1].send(JSON.stringify({ type: 'delta', id: 'first', text: 'Новая фраза' }));
  await expect(transcript.locator('.recorder-transcript-partial')).toHaveText('Новая фраза');
  sockets[0].send(JSON.stringify({ type: 'completed', id: 'tail', text: 'Последняя фраза старой сессии.' }));
  await sockets[0].close();
  sockets[1].send(JSON.stringify({ type: 'completed', id: 'first', text: 'Новая фраза.' }));
  const history = ['Первая фраза.', 'Последняя фраза старой сессии.', 'Новая фраза.'];
  await expect(transcript.locator('p')).toHaveText(history);

  sockets[1].send(JSON.stringify({ type: 'rotate' }));
  await expect.poll(() => sockets.length).toBe(3);
  await expect.poll(() => drained).toEqual([0, 1]);
  expect(received[2]).toBe(0);
  sockets[2].send(JSON.stringify({ type: 'ready' }));
  await expect.poll(() => received[2]).toBeGreaterThan(0);
  sockets[2].send(JSON.stringify({ type: 'completed', id: 'first', text: 'Третья сессия.' }));
  sockets[1].send(JSON.stringify({ type: 'completed', id: 'tail', text: 'Вторая сессия завершена.' }));
  await sockets[1].close();
  const afterTwoRotations = [...history, 'Вторая сессия завершена.', 'Третья сессия.'];
  await expect(transcript.locator('p')).toHaveText(afterTwoRotations);

  // A subsequent replacement can still fail before it becomes ready.
  sockets[2].send(JSON.stringify({ type: 'rotate' }));
  await expect.poll(() => sockets.length).toBe(4);
  await sockets[3].close({ code: 1011 });
  await expect(transcript.locator('p')).toHaveText(afterTwoRotations);
  await expect(recorder.getByRole('status')).toHaveText('Идёт запись');
});

test('live transcript follows new speech, preserves reading position and only processes the remaining audio on finish', async ({ page }) => {
  test.setTimeout(50_000);
  const first = 'Первый вопрос обсуждения. '.repeat(160).trim();
  const second = 'Переходим к следующему вопросу.';
  const liveBytes: number[] = [];
  const finalBytes: number[] = [];
  await page.route(transcriptionRoute, route => {
    const preview = new URL(route.request().url()).searchParams.has('preview');
    (preview ? liveBytes : finalBytes).push(route.request().postDataBuffer()!.length - 44);
    return route.fulfill({ json: { transcript: preview ? (liveBytes.length === 1 ? first : second) : 'Конец записи.' } });
  });
  await page.route('**/api/thesis-assistant/answer', route => route.fulfill({
    contentType: 'application/x-ndjson', body: '{"type":"delta","text":"Готово."}\n{"type":"done","recordIds":[]}\n',
  }));
  await useTestMicrophone(page);
  await startFromHome(page);
  const recorder = page.getByTestId('recorder-page');
  const view = recorder.getByRole('region', { name: 'Текст записи' });
  const height = await view.evaluate(el => el.clientHeight);
  await page.setViewportSize({ width: 1440, height: 650 });
  await expect.poll(() => view.evaluate(el => el.clientHeight)).toBeLessThan(height - 150);
  await expect(recorder.getByRole('button', { name: 'Завершить', exact: true })).toBeInViewport();
  await expect(view.getByText(first, { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => view.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  await view.hover();
  await page.mouse.wheel(0, -1000);
  await expect.poll(() => view.evaluate(el => el.scrollTop)).toBe(0);
  await expect(view.getByText(second, { exact: true })).toBeAttached({ timeout: 15_000 });
  expect(await view.evaluate(el => el.scrollTop)).toBe(0);
  await expect(recorder.getByRole('status')).toHaveText('Идёт запись');
  // Leave at least one committed PCM chunk for final processing.
  await expect(recorder.getByRole('timer')).toHaveText('00:13');
  await recorder.getByRole('button', { name: 'Завершить', exact: true }).click();
  await expect(page.getByText('Готово.', { exact: true })).toBeVisible({ timeout: 15_000 });
  await page.getByRole('tab', { name: /^Транскрипция/ }).click();
  await expect(page.locator('.transcript-segment p')).toHaveText([first, second, 'Конец записи.']);
  const audioBytes = await page.locator('audio').evaluate(async audio => (await (await fetch(audio.src)).blob()).size - 44);
  expect(finalBytes).toHaveLength(1);
  expect([...liveBytes, ...finalBytes].reduce((sum, bytes) => sum + bytes, 0)).toBe(audioBytes);
});

test('finishing opens the overview and reuses the running checkpoint before transcribing the tail', async ({ page }) => {
  let releaseCheckpoint!: () => void;
  const waitForRelease = new Promise<void>(resolve => { releaseCheckpoint = resolve; });
  const requests: { preview: boolean; bytes: number }[] = [];
  await page.route(transcriptionRoute, async route => {
    const preview = new URL(route.request().url()).searchParams.has('preview');
    requests.push({ preview, bytes: route.request().postDataBuffer()!.length - 44 });
    if (preview) await waitForRelease;
    await route.fulfill({ json: { transcript: preview ? 'Первый фрагмент.' : 'Последний фрагмент.' } });
  });
  await page.route('**/api/thesis-assistant/answer', route => {
    expect(route.request().postDataJSON().sources[0].text).toBe('Первый фрагмент.\n\nПоследний фрагмент.');
    return route.fulfill({ contentType: 'application/x-ndjson',
      body: '{"type":"delta","text":"Резюме по всей записи."}\n{"type":"done","recordIds":[]}\n' });
  });
  try {
    await useTestMicrophone(page);
    await startFromHome(page);
    const recorder = page.getByTestId('recorder-page');
    await expect.poll(() => requests.length, { timeout: 10_000 }).toBe(1);
    await expect(recorder.getByRole('timer')).toHaveText('00:07');
    await recorder.getByRole('button', { name: 'Завершить', exact: true }).click();
    await expect(page).toHaveURL(/#\/records\/.+\/summary$/);
    await expect(page.getByRole('heading', { name: 'Резюме', exact: true })).toBeVisible();
    expect(requests.map(request => request.preview)).toEqual([true]);
  } finally {
    releaseCheckpoint();
  }
  await expect(page.getByText('Резюме по всей записи.', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: /^Транскрипция/ }).click();
  await expect(page.locator('.transcript-segment p')).toHaveText(['Первый фрагмент.', 'Последний фрагмент.']);
  expect(requests.map(request => request.preview)).toEqual([true, false]);
  const recorded = await page.locator('audio').evaluate(async audio => (await (await fetch(audio.src)).blob()).size - 44);
  expect(requests.reduce((sum, request) => sum + request.bytes, 0)).toBe(recorded);
});

test('a preview error leaves the microphone running; retry, pause, reload and restart preserve the right draft', async ({ page }) => {
  test.setTimeout(40_000);
  let requests = 0;
  await page.route(transcriptionRoute, route => ++requests === 1
    ? route.fulfill({ status: 503, json: { error: 'Временно недоступно.' } })
    : route.fulfill({ json: { transcript: 'Проверка черновика.' } }));
  await useTestMicrophone(page);
  await startFromHome(page);
  const recorder = page.getByTestId('recorder-page');
  const log = recorder.getByRole('log');
  await expect(recorder.getByRole('alert')).toContainText('Временно недоступно.', { timeout: 15_000 });
  await expect(recorder.getByRole('status')).toHaveText('Идёт запись');
  await recorder.getByRole('button', { name: 'Повторить', exact: true }).click();
  await expect(log).toContainText('Проверка черновика.');
  await recorder.getByRole('button', { name: 'Пауза', exact: true }).click();
  await expect(recorder.getByRole('status')).toHaveText('Запись на паузе');
  await page.reload();
  await expect(log).toContainText('Проверка черновика.');
  await recorder.getByRole('button', { name: 'Заново', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Начать заново', exact: true }).click();
  await expect(log).toHaveText('');
  await expect(recorder.getByRole('status')).toHaveText('Идёт запись');
});

test('switching microphones keeps the current draft recording and preserves the last working input on failure', async ({ page }) => {
  await page.route(transcriptionRoute, route => route.fulfill({ json: { transcript: 'Распознавание продолжается.' } }));
  await useTestMicrophone(page);
  await startFromHome(page);
  const recorder = page.getByTestId('recorder-page');
  await expect(recorder.getByRole('status')).toHaveText('Идёт запись');
  const microphone = recorder.getByRole('button', { name: /^Микрофон:/ });
  await expect(microphone).toHaveAccessibleName('Микрофон: Микрофон MacBook');
  await page.evaluate(() => {
    const media = navigator.mediaDevices;
    const original = media.getUserMedia.bind(media);
    Reflect.set(window, 'previousRecorderTrack', Reflect.get(window, 'latestRecorderTrack'));
    media.enumerateDevices = async () => [
      { kind: 'audioinput', deviceId: 'default', label: 'Default - Микрофон MacBook', groupId: 'macbook' },
      { kind: 'audioinput', deviceId: 'built-in', label: 'Микрофон MacBook', groupId: 'macbook' },
      { kind: 'audioinput', deviceId: 'usb-audio', label: 'USB-микрофон' },
      { kind: 'audioinput', deviceId: 'unavailable', label: 'Недоступный микрофон' },
    ] as MediaDeviceInfo[];
    media.getUserMedia = async constraints => {
      const audio = constraints?.audio as MediaTrackConstraints;
      const device = (audio.deviceId as ConstrainDOMStringParameters | undefined)?.exact;
      if (device === 'unavailable') throw new DOMException('Unavailable', 'NotFoundError');
      const stream = await original(constraints);
      if (device === 'usb-audio') Object.defineProperty(stream.getAudioTracks()[0], 'label', { value: 'USB-микрофон' });
      return stream;
    };
  });
  await expect(recorder.getByRole('timer')).not.toHaveText('00:00');
  await microphone.click();
  await page.getByRole('menuitemradio', { name: 'USB-микрофон', exact: true }).click();
  await expect(microphone).toHaveAccessibleName('Микрофон: USB-микрофон');
  await expect(recorder.getByRole('status')).toHaveText('Идёт запись');
  expect(await page.evaluate(() => (Reflect.get(window, 'previousRecorderTrack') as MediaStreamTrack).readyState)).toBe('ended');
  const timeAfterSwitch = await recorder.getByRole('timer').textContent();
  await expect(recorder.getByRole('timer')).not.toHaveText(timeAfterSwitch!);

  await microphone.click();
  await expect(page.getByRole('menuitemradio', { name: 'USB-микрофон', exact: true })).toBeChecked();
  await page.getByRole('menuitemradio', { name: 'Недоступный микрофон', exact: true }).click();
  await expect(recorder.getByRole('alert')).toContainText('Микрофон не найден');
  await expect(recorder.getByRole('status')).toHaveText('Идёт запись');
  await expect(microphone).toHaveAccessibleName('Микрофон: USB-микрофон');
  await expect(recorder.getByRole('timer')).not.toHaveText('00:00');
  expect(await page.evaluate(() => (Reflect.get(window, 'latestRecorderTrack') as MediaStreamTrack).readyState)).toBe('live');
  await expect(recorder.getByRole('log')).toContainText('Распознавание продолжается.', { timeout: 10_000 });

  await recorder.getByRole('button', { name: 'Пауза', exact: true }).click();
  await expect(recorder.getByRole('status')).toHaveText('Запись на паузе');
  await expect(microphone).toHaveAccessibleName('Микрофон: USB-микрофон');
  await microphone.click();
  await page.getByRole('menuitemradio', { name: 'По умолчанию', exact: true }).click();
  await expect(microphone).toHaveAccessibleName('Микрофон: Микрофон MacBook');
  await expect(recorder.getByRole('status')).toHaveText('Запись на паузе');
  await page.reload();
  await expect(microphone).toHaveAccessibleName('Микрофон: Микрофон MacBook');
});

test('continuous sound fills the recorder waveform and survives pause and resize', async ({ page }) => {
  // VINi intentionally draws a flat baseline with reduced motion enabled.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.setViewportSize({ width: 1179, height: 934 });
  await useTestMicrophone(page);
  await startFromHome(page);
  const recorder = page.getByTestId('recorder-page');
  const waveform = recorder.locator('[data-slot="live-waveform"]');
  await expect(waveform).toBeVisible();
  const signalCoverage = () => waveform.evaluate(root => {
    const track = root.getBoundingClientRect();
    const visible = Array.from(root.querySelectorAll('[data-slot="waveform-bar"]'), bar => bar.getBoundingClientRect())
      .filter(bar => bar.left >= track.left && bar.right <= track.right);
    return visible.filter(bar => bar.height > track.height / 2).length / visible.length;
  });
  // Let the real samples from the test oscillator reach the left edge.
  await expect.poll(signalCoverage, { timeout: 15_000 }).toBe(1);
  await recorder.getByRole('button', { name: 'Пауза', exact: true }).click();
  await expect(recorder.getByRole('status')).toHaveText('Запись на паузе');
  await page.setViewportSize({ width: 740, height: 900 });
  await expect.poll(signalCoverage).toBe(1);
  await page.setViewportSize({ width: 1179, height: 934 });
  await expect.poll(signalCoverage).toBe(1);
  await recorder.getByRole('button', { name: 'Продолжить', exact: true }).click();
  await expect(recorder.getByRole('status')).toHaveText('Идёт запись');
  // The new microphone can take a few frames to start.
  await expect.poll(signalCoverage, { timeout: 1500 }).toBeGreaterThan(0.95);
  await recorder.getByRole('button', { name: 'Заново', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Начать заново', exact: true }).click();
  await expect.poll(signalCoverage).toBeLessThan(0.5);
});

test('the live waveform follows the recorded stream and freezes on pause', async ({ page }) => {
  await useTestMicrophone(page);
  await startFromHome(page);
  const recorder = page.getByTestId('recorder-page');
  const waveform = recorder.locator('[data-slot="live-waveform"]');
  await expect(waveform).toBeVisible();
  await expect(waveform).toHaveAttribute('data-state', 'active');
  await expect(waveform).toHaveAttribute('data-size', 'sm');

  const bars = waveform.locator('[data-slot="waveform-bar"]');
  const levels = () => bars.evaluateAll(elements =>
    elements.map(el => Number((el as HTMLElement).style.getPropertyValue('--waveform-scale'))));
  const latestLevel = async () => (await levels()).at(-1);
  const changeGain = (gain: number) => page.evaluate(value => Reflect.get(window, 'setRecorderTestGain')(value), gain);

  await expect.poll(latestLevel).toBeGreaterThan(0.5);
  await changeGain(0);
  await expect.poll(latestLevel).toBeLessThan(0.1);
  await changeGain(0.2);
  await expect.poll(latestLevel).toBeGreaterThan(0.5);
  const moderateLevel = (await latestLevel())!;
  await changeGain(0.5);
  await expect.poll(latestLevel).toBeGreaterThan(moderateLevel + 0.05);
  await expect.poll(latestLevel).toBeLessThan(0.99);
  await recorder.getByRole('button', { name: 'Пауза', exact: true }).click();
  await expect(recorder.getByRole('status')).toHaveText('Запись на паузе');
  const pausedLevels = await levels();
  await changeGain(0);
  expect(await levels()).toEqual(pausedLevels);

  await recorder.getByRole('button', { name: 'Продолжить', exact: true }).click();
  await expect(recorder.getByRole('status')).toHaveText('Идёт запись');
  await changeGain(0);
  await expect.poll(latestLevel).toBeLessThan(0.1);
  await changeGain(0.5);
  await expect.poll(latestLevel).toBeGreaterThan(0.5);
});

for (const flow of ['new', 'saved']) {
  test(`speaker recognition splits a ${flow} recording without losing word timings`, async ({ page }) => {
    let enabled = flow === 'new';
    let speakerRequests = 0;
    let summaryRequests = 0;
    let recordingSize = 0;
    await page.route('**/api/thesis-assistant/status', route => route.fulfill({
      json: { live: true, ...(enabled ? { speakerDiarizationMaxBytes: 24_000_000 } : {}) },
    }));
    await page.route(transcriptionRoute, route => {
      const request = route.request();
      const params = new URL(request.url()).searchParams;
      const bytes = request.postDataBuffer()!.length;
      const duration = (bytes - 44) / 48_000;
      if (params.get('diarization') === '1') {
        speakerRequests++;
        expect(bytes).toBe(recordingSize);
        return route.fulfill({ json: { turns: [
          { speaker: 'A', start: 0, end: duration / 2, text: 'Начинаем.' },
          { speaker: 'B', start: duration / 2, end: duration, text: 'Готово.' },
        ] } });
      }
      recordingSize = bytes;
      expect(params.get('timestamps')).toBe('word');
      return route.fulfill({ json: {
        transcript: 'Начинаем. Готово.',
        words: [
          { from: 0, to: 8, start: 0, end: duration / 2 },
          { from: 10, to: 16, start: duration / 2, end: duration },
        ],
      } });
    });
    await page.route('**/api/thesis-assistant/answer', route => {
      summaryRequests++;
      return route.fulfill({
        contentType: 'application/x-ndjson',
        body: '{"type":"delta","text":"Тестовое резюме."}\n{"type":"done","recordIds":[]}\n',
      });
    });
    await useTestMicrophone(page);
    await startFromHome(page);
    const recorder = page.getByTestId('recorder-page');
    await expect(recorder.getByRole('timer')).toHaveText('00:02');
    await recorder.getByRole('button', { name: 'Завершить', exact: true }).click();
    // The summary header is ready before the lazy material renderer loads.
    await expect(page.getByRole('heading', { name: 'Резюме', exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Тестовое резюме.', { exact: true })).toBeVisible({ timeout: 10_000 });
    await page.getByRole('tab', { name: /^Транскрипция/ }).click();
    if (flow === 'saved') {
      await expect(page.getByTestId('segment-audio-0').locator('p')).toHaveText('Начинаем. Готово.');
      enabled = true;
      await page.reload();
      await page.getByRole('button', { name: 'Действия', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Идентифицировать спикеров' }).click();
      const confirm = page.getByRole('dialog', { name: 'Идентифицировать спикеров?' });
      await expect(confirm.getByText(/Отправим аудио в OpenAI/)).toBeVisible();
      expect(speakerRequests).toBe(0);
      await confirm.getByRole('button', { name: 'Идентифицировать спикеров', exact: true }).click();
    }

    const segments = page.locator('.transcript-segment');
    await expect(segments.locator('header strong')).toHaveText(['Спикер 1', 'Спикер 2']);
    await expect(segments.locator('p')).toHaveText(['Начинаем.', 'Готово.']);
    await page.reload();
    await expect(segments.locator('header strong')).toHaveText(['Спикер 1', 'Спикер 2']);
    const slider = page.getByRole('slider', { name: 'Позиция воспроизведения' });
    await expect(slider).toBeEnabled();
    const bounds = (await slider.boundingBox())!;
    await page.mouse.click(bounds.x + bounds.width * 0.75, bounds.y + bounds.height / 2);
    await expect(segments.last().locator('mark')).toHaveText('Готово');
    await page.getByRole('combobox', { name: 'Спикер' }).click();
    await page.getByRole('option', { name: 'Спикер 2', exact: true }).click();
    await expect(segments.locator('header strong')).toHaveText(['Спикер 2']);
    expect(speakerRequests).toBe(1);
    expect(summaryRequests).toBe(1);
  });
}

test('the saved waveform reflects the audio and supports click, drag and keyboard seeking', async ({ page }) => {
  test.setTimeout(45_000);
  let transcriptionRequests = 0;
  const transcript = 'Первый фрагмент.';
  await page.route(transcriptionRoute, route => {
    const request = route.request();
    expect(new URL(request.url()).searchParams.get('timestamps')).toBe('word');
    const wav = request.postDataBuffer()!;
    const duration = (wav.length - 44) / 48_000;
    return route.fulfill({ json: {
      transcript,
      words: ++transcriptionRequests === 1 ? undefined : [
        { from: 0, to: 6, start: 0, end: duration * 0.45 },
        { from: 7, to: 15, start: duration * 0.55, end: duration * 0.97 },
      ],
    } });
  });
  await page.route('**/api/thesis-assistant/answer', route => route.fulfill({
    contentType: 'application/x-ndjson',
    body: [
      { type: 'delta', text: 'Тестовое резюме.' },
      { type: 'done', recordIds: [] },
    ].map(event => JSON.stringify(event)).join('\n') + '\n',
  }));
  await useTestMicrophone(page);
  await startFromHome(page);
  const recorder = page.getByTestId('recorder-page');
  await expect(recorder.getByRole('status')).toHaveText('Идёт запись');
  await page.evaluate(() => Reflect.get(window, 'setRecorderTestGain')(0));
  await expect(recorder.getByRole('timer')).toHaveText('00:01');
  await page.evaluate(() => Reflect.get(window, 'setRecorderTestGain')(0.5));
  await expect(recorder.getByRole('timer')).toHaveText('00:02');
  await recorder.getByRole('button', { name: 'Завершить', exact: true }).click();
  await expect(page).toHaveURL(/#\/records\/.+\/summary$/);
  await expect(page.getByText('Тестовое резюме.', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: /^Транскрипция/ }).click();
  const segment = page.getByTestId('segment-audio-0');
  await expect(segment.locator('p')).toHaveText(transcript);
  await expect(segment.getByText('На паузе')).toBeVisible();
  await expect(segment.locator('mark')).toHaveCount(0);
  expect(transcriptionRequests).toBe(1);
  const fallbackSlider = page.getByRole('slider', { name: 'Позиция воспроизведения' });
  await fallbackSlider.press('End');
  await expect.poll(async () => Number(await fallbackSlider.inputValue())).toBeGreaterThan(1);
  await segment.getByRole('button', { name: transcript, exact: true }).click();
  await expect.poll(async () => Number(await fallbackSlider.inputValue())).toBe(0);
  await expect(segment.getByText('На паузе')).toBeVisible();
  await page.getByRole('button', { name: 'Действия', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Уточнить таймкоды слов' }).click();
  const confirmation = page.getByRole('dialog', { name: 'Уточнить таймкоды слов?' });
  await expect(confirmation).toBeVisible();
  expect(transcriptionRequests).toBe(1);
  await confirmation.getByRole('button', { name: 'Уточнить таймкоды', exact: true }).click();
  await expect(segment.locator('mark')).toHaveText('Первый');
  expect(transcriptionRequests).toBe(2);
  await expect(segment.locator('p')).toHaveText(transcript);
  await page.reload();

  const dock = page.getByTestId('player-dock');
  const slider = dock.getByRole('slider', { name: 'Позиция воспроизведения' });
  const waveform = dock.locator('[data-slot="voice-note-seek"]');
  await expect(waveform).toBeVisible();
  await expect(waveform).toHaveAttribute('data-controlled', 'true');
  await expect(page.locator('audio')).toHaveCount(1);
  await expect(slider).toHaveCount(1);
  const heights = await waveform.locator('[data-slot="waveform-bar"]').evaluateAll(bars =>
    bars.map(bar => bar.getBoundingClientRect().height));
  const quietHeight = heights[Math.floor(heights.length * 0.25)];
  expect(quietHeight).toBeLessThan(5);
  expect(heights[Math.floor(heights.length * 0.75)]).toBeGreaterThan(quietHeight * 2);

  const duration = Number(await slider.getAttribute('max'));
  const bounds = await slider.boundingBox();
  if (!bounds) throw new Error('Seek bar is missing');
  const target = (fraction: number) => bounds.x + bounds.width * fraction;
  const centerY = bounds.y + bounds.height / 2;
  const audioPosition = () => page.locator('audio').evaluate((audio: HTMLAudioElement) => audio.currentTime);
  await page.mouse.click(target(0.25), centerY);
  await expect.poll(audioPosition).toBeCloseTo(duration * 0.25, 1);
  await expect(segment.locator('mark')).toHaveText('Первый');

  const firstWordBox = await segment.getByRole('button', { name: 'Первый', exact: true }).boundingBox();
  const secondWordBox = await segment.getByRole('button', { name: 'фрагмент', exact: true }).boundingBox();
  if (!firstWordBox || !secondWordBox) throw new Error('Transcript word buttons are missing');
  await page.mouse.move(firstWordBox.x + 2, firstWordBox.y + firstWordBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(secondWordBox.x + secondWordBox.width - 2, secondWordBox.y + secondWordBox.height / 2, { steps: 5 });
  await page.mouse.up();
  expect(await page.evaluate(() => window.getSelection()?.toString())).toMatch(/Первый фрагмен/u);
  await expect.poll(audioPosition).toBeCloseTo(duration * 0.25, 1);
  await page.evaluate(() => window.getSelection()?.removeAllRanges());

  await page.locator('audio').evaluate(audio => {
    audio.dataset.seekCount = '0';
    audio.addEventListener('seeking', () => { audio.dataset.seekCount = String(Number(audio.dataset.seekCount) + 1); });
  });
  await page.mouse.move(target(0.25), centerY);
  await page.mouse.down();
  await page.mouse.move(target(0.75), centerY, { steps: 12 });
  const thumbCenter = () => waveform.locator('[data-slot="voice-note-cursor"]').evaluate(thumb => {
    const box = thumb.getBoundingClientRect();
    return box.left + box.width / 2;
  });
  await expect.poll(async () => Math.abs(await thumbCenter() - target(0.75))).toBeLessThan(5);
  await expect.poll(audioPosition).toBeCloseTo(duration * 0.25, 1);
  await expect(segment.locator('mark')).toHaveText('фрагмент');
  await expect(page.locator('audio')).toHaveAttribute('data-seek-count', '0');
  await page.mouse.up();
  await expect.poll(audioPosition).toBeCloseTo(duration * 0.75, 1);
  await expect(page.locator('audio')).toHaveAttribute('data-seek-count', '1');
  await expect(segment.locator('mark')).toHaveText('фрагмент');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: target(0.75), y: centerY, button: 'left', buttons: 1, clickCount: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: target(0.25), y: centerY, button: 'left', buttons: 0, clickCount: 1 });
  await expect.poll(audioPosition).toBeCloseTo(duration * 0.25, 1);
  await expect.poll(async () => Number(await slider.inputValue())).toBeCloseTo(duration * 0.25, 1);
  await expect(page.locator('audio')).toHaveAttribute('data-seek-count', '2');
  await expect(segment.locator('mark')).toHaveText('Первый');
  const { activeColors, expectedColors } = await segment.locator('mark.is-current').evaluate(mark => {
    const readColors = (element: Element) => {
      const style = getComputedStyle(element);
      return { background: style.backgroundColor, text: style.color };
    };
    const swatch = document.createElement('span');
    swatch.style.backgroundColor = 'var(--vini-theme-acc-fill-selected)';
    swatch.style.color = 'var(--vini-brand-main-light-foreground-primary)';
    mark.parentElement!.append(swatch);
    const expectedColors = readColors(swatch);
    swatch.remove();
    return { activeColors: readColors(mark), expectedColors };
  });
  expect(activeColors).toEqual(expectedColors);
  const timecode = segment.getByRole('button', { name: '00:00', exact: true });
  await expect(timecode).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  const activeTimecode = await timecode.evaluate(button => getComputedStyle(button).backgroundColor);

  // Hold a native completion while the user requests two newer positions.
  await page.locator('audio').evaluate(audio => {
    audio.dataset.holdSeeked = 'true';
    audio.addEventListener('seeked', event => {
      if (audio.dataset.holdSeeked !== 'true') return;
      audio.dataset.heldSeeked = 'true';
      event.stopImmediatePropagation();
    }, { capture: true });
  });
  await page.mouse.click(target(0.75), centerY);
  await expect(page.locator('audio')).toHaveAttribute('data-held-seeked', 'true');
  await page.mouse.click(target(0.25), centerY);
  await page.mouse.click(target(0.5), centerY);
  await expect.poll(audioPosition).toBeCloseTo(duration * 0.75, 1);
  await expect.poll(async () => Number(await slider.inputValue())).toBeCloseTo(duration * 0.5, 1);
  await expect(segment.locator('mark')).toHaveCount(0);
  await expect(timecode).toHaveCSS('background-color', activeTimecode);
  await page.locator('audio').evaluate(audio => {
    delete audio.dataset.holdSeeked;
    audio.dispatchEvent(new Event('seeked'));
  });
  await expect.poll(audioPosition).toBeCloseTo(duration * 0.5, 1);
  await expect.poll(async () => Number(await slider.inputValue())).toBeCloseTo(duration * 0.5, 1);
  await expect(page.locator('audio')).toHaveAttribute('data-seek-count', '4');
  await page.mouse.click(target(0.25), centerY);
  await expect(segment.locator('mark')).toHaveText('Первый');
  const search = page.getByRole('textbox', { name: 'Поиск в транскрипции' });
  await search.fill('фрагмент');
  await expect(segment.locator('mark')).toHaveText('фрагмент');
  await expect(segment.locator('mark[data-current-match="true"]')).toHaveCSS('background-color', activeColors.background);
  await search.fill('Первый фрагмент');
  await expect.poll(async () => (await segment.locator('mark[data-current-match="true"]').allTextContents()).join('')).toBe('Первый фрагмент');
  await segment.getByRole('button', { name: 'фрагмент', exact: true }).click();
  await expect.poll(audioPosition).toBeCloseTo(duration * 0.55, 1);
  await search.press('Escape');
  await segment.getByRole('button', { name: 'Первый', exact: true }).click();
  await expect.poll(audioPosition).toBe(0);
  await expect(segment.locator('mark')).toHaveText('Первый');
  await slider.press('Home');
  await expect.poll(audioPosition).toBe(0);
  await expect(segment.locator('mark')).toHaveText('Первый');
  await slider.press('ArrowRight');
  await expect.poll(audioPosition).toBeCloseTo(0.1);
  await segment.evaluate(article => {
    const observer = new MutationObserver(() => {
      if (article.querySelector('mark.is-current')?.textContent !== 'фрагмент') return;
      article.dataset.followedPlayback = 'true';
      observer.disconnect();
    });
    observer.observe(article, { childList: true, subtree: true, characterData: true });
  });
  await dock.getByRole('button', { name: 'Воспроизвести запись' }).click();
  await expect(segment).toHaveAttribute('data-followed-playback', 'true');
  await expect(timecode).toHaveCSS('background-color', activeTimecode);
  await slider.press('End');
  await expect.poll(audioPosition).toBeCloseTo(duration);

  await page.setViewportSize({ width: 740, height: 900 });
  await expect(waveform).toBeInViewport({ ratio: 1 });
  await slider.press('Home');
  await expect.poll(audioPosition).toBe(0);

  await page.goto('/?preview=1#/records/architecture-review/summary?area=project');
  await expect(dock.locator('[data-slot="voice-note-seek"]')).toHaveCount(0);
  await expect(slider).toBeEnabled();
  await slider.press('End');
  await expect(slider).toHaveValue('3480');
});

test('dragging keeps the thumb responsive during playback and previews words while paused', async ({ page }) => {
  test.setTimeout(55_000);
  const record: Recording = {
    id: 'playback-preview', audioId: 'playback-preview', title: 'Проверка перемотки',
    source: 'microphone', createdAt: new Date().toISOString(), server: 'thesis.sever.ru',
    duration: 60, areaId: 'personal', folderId: null, status: 'ready',
    materials: { transcript: true, summary: false }, transcriptRevision: 1, summaryRevision: 0, summary: '',
    transcript: [{
      id: 'audio-0', speaker: 'Фрагмент', color: '', start: 0, end: 40, text: 'Первый Второй',
      words: [
        { from: 0, to: 6, start: 0, end: 20 },
        { from: 7, to: 13, start: 20, end: 40 },
      ],
    }, {
      id: 'audio-1', speaker: 'Фрагмент', color: '', start: 40, end: 60, text: 'Третий',
      words: [{ from: 0, to: 6, start: 40, end: 60 }],
    }],
  };
  await page.goto('/?preview=1#/home');
  await page.evaluate(async ({ key, record }) => {
    const sampleRate = 24_000;
    const pcm = new Int16Array(record.duration! * sampleRate);
    for (let i = 0; i < pcm.length; i++) pcm[i] = Math.sin(i * 2 * Math.PI * 440 / sampleRate) * 1000;
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('thesis-dictaphone', 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('audio', { autoIncrement: true }).createIndex('asset', 'asset');
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('audio', 'readwrite');
      tx.objectStore('audio').add({ asset: `preview:${record.audioId}`, bytes: new Blob([pcm]) });
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
    db.close();
    localStorage.setItem(key, JSON.stringify(record));
  }, { key: `${STORAGE_KEY}:preview-audio:${record.audioId}`, record });
  await page.goto(`/?preview=1&playback-check=1#/records/${record.id}/transcript`);

  const dock = page.getByTestId('player-dock');
  const waveform = dock.locator('[data-slot="voice-note-seek"]');
  const slider = dock.getByRole('slider', { name: 'Позиция воспроизведения' });
  const track = waveform;
  const mark = page.locator('.transcript-segment mark.is-current');
  await expect(waveform).toBeVisible({ timeout: 12_000 });
  await expect(page.locator('audio')).toHaveCount(1);
  const box = await track.boundingBox();
  if (!box) throw new Error('Seek bar is missing');
  const x = (fraction: number) => box.x + box.width * fraction;
  const y = box.y + box.height / 2;
  const snapshot = () => page.evaluate(() => {
    const wave = document.querySelector('[data-slot="voice-note-seek"]')!;
    const audio = document.querySelector('audio')!;
    const track = wave.getBoundingClientRect();
    const thumb = wave.querySelector('[data-slot="voice-note-cursor"]')!.getBoundingClientRect();
    const thumbCenter = thumb.left + thumb.width / 2;
    return {
      audio: audio.currentTime, shown: (thumbCenter - track.left) / track.width * audio.duration, paused: audio.paused,
      thumb: thumbCenter, seekCount: Number(audio.dataset.seekCount ?? 0),
    };
  });
  await page.locator('audio').evaluate(audio => {
    audio.addEventListener('seeking', () => { audio.dataset.seekCount = String(Number(audio.dataset.seekCount ?? 0) + 1); });
  });

  await dock.getByRole('button', { name: 'Вперёд на 30 секунд' }).focus();
  await page.keyboard.press('Tab');
  await expect(slider).toBeFocused();
  await expect(waveform).toHaveCSS('outline-style', 'solid');

  await page.mouse.click(x(0.26), y + 15);
  await expect(slider).not.toBeFocused();
  await expect(waveform).toHaveCSS('outline-style', 'none');
  await expect(mark).toHaveText('Первый');
  const play = dock.getByRole('button', { name: 'Воспроизвести запись' });
  const pause = dock.getByRole('button', { name: 'Поставить на паузу' });
  await expect(play).toHaveCSS('border-top-left-radius', '9999px');
  await page.locator('audio').evaluate(audio => {
    audio.dataset.holdPlaybackEvents = 'true';
    for (const type of ['play', 'timeupdate']) {
      audio.addEventListener(type, event => {
        if (audio.dataset.holdPlaybackEvents === 'true') event.stopImmediatePropagation();
      }, { capture: true });
    }
  });
  await play.click();
  await expect(pause).toBeVisible();
  await page.locator('audio').evaluate(audio => { delete audio.dataset.holdPlaybackEvents; });
  await expect.poll(async () => (await snapshot()).paused, { timeout: 10_000 }).toBe(false);
  await expect.poll(async () => (await snapshot()).audio).toBeGreaterThan(15.7);
  await expect.poll(async () => {
    const { audio, shown } = await snapshot();
    return Math.abs(audio - shown);
  }).toBeLessThan(0.08);

  const before = await snapshot();
  await page.mouse.move(before.thumb, y);
  await page.mouse.down();
  await page.mouse.move(x(0.75), y, { steps: 5 });
  await expect.poll(async () => Math.abs((await snapshot()).thumb - x(0.75))).toBeLessThan(2);
  await expect(waveform).toHaveCSS('outline-style', 'none');
  await expect.poll(async () => (await snapshot()).audio, { timeout: 10_000 }).toBeGreaterThan(20.1);
  const dragged = await snapshot();
  expect(dragged.paused).toBe(false);
  expect(dragged.seekCount).toBe(before.seekCount);
  await expect(mark).toHaveText('Первый');
  await page.mouse.up();
  await expect(mark).toHaveText('Третий');
  await expect.poll(async () => (await snapshot()).audio).toBeGreaterThan(44);

  await page.mouse.click(x(0.6), y);
  await page.mouse.click(x(0.2), y);
  await expect(mark).toHaveText('Первый');
  await expect.poll(async () => {
    const { audio, shown, paused } = await snapshot();
    return !paused && audio >= 11.8 && audio < 20 && Math.abs(audio - shown) < 0.08;
  }).toBe(true);

  await pause.click();
  const paused = await snapshot();
  expect(paused.paused).toBe(true);
  await page.mouse.move(paused.thumb, y);
  await page.mouse.down();
  await page.mouse.move(x(0.5), y, { steps: 5 });
  await expect(mark).toHaveText('Второй');
  await page.mouse.move(x(0.75), y, { steps: 5 });
  await expect(mark).toHaveText('Третий');
  await expect(page.getByTestId('segment-audio-0')).toHaveAttribute('aria-current', 'true');
  expect((await snapshot()).audio).toBe(paused.audio);
  await page.keyboard.press('Escape');
  await expect(mark).toHaveText('Первый');
  await page.mouse.up();
  expect((await snapshot()).seekCount).toBe(paused.seekCount);

  await slider.evaluate(element => {
    element.addEventListener('pointerdown', event => { element.dataset.dragPointerId = String(event.pointerId); }, { once: true });
  });
  await page.mouse.move(paused.thumb, y);
  await page.mouse.down();
  await page.mouse.move(x(0.5), y, { steps: 5 });
  await expect(mark).toHaveText('Второй');
  await slider.evaluate(element => {
    const pointerId = Number(element.dataset.dragPointerId);
    if (!element.hasPointerCapture(pointerId)) throw new Error('The waveform did not capture the pointer');
    element.releasePointerCapture(pointerId);
  });
  await page.mouse.move(x(0.75), y - 80, { steps: 5 });
  await expect(mark).toHaveText('Третий');
  await page.mouse.up();
  await expect(page.getByTestId('segment-audio-1')).toHaveAttribute('aria-current', 'true');
  expect((await snapshot()).audio).toBeGreaterThan(44);
  expect((await snapshot()).paused).toBe(true);

  // Several gestures may finish before the first native seeked event is delivered.
  const seekBeforeNotification = (fractions: number[], startPlayback = false) => page.evaluate(({ fractions, startPlayback }) => {
    const audio = document.querySelector('audio')!;
    const waveform = document.querySelector<HTMLElement>('[data-slot="voice-note-seek"]')!;
    const input = waveform.querySelector('input')!;
    const box = input.getBoundingClientRect();
    audio.addEventListener('seeked', event => event.stopImmediatePropagation(), { capture: true, once: true });
    for (const fraction of fractions) {
      const pointer = { bubbles: true, isPrimary: true, pointerId: 31, button: 0, clientX: box.left + box.width * fraction };
      input.dispatchEvent(new PointerEvent('pointerdown', pointer));
      input.dispatchEvent(new PointerEvent('pointerup', pointer));
    }
    if (!startPlayback) return audio.currentTime;
    const nativePlay = audio.play.bind(audio);
    let position: number | undefined;
    audio.play = () => {
      position = audio.currentTime;
      return nativePlay();
    };
    document.querySelector<HTMLButtonElement>('.player-play-toggle')!.click();
    audio.play = nativePlay;
    return position;
  }, { fractions, startPlayback });
  const positionAtPlay = await seekBeforeNotification([0.86, 0.14, 0.72, 0.4], true);
  expect(positionAtPlay).toBeCloseTo(24, 1);
  await expect(mark).toHaveText('Второй');
  await expect.poll(async () => {
    const { audio, paused } = await snapshot();
    return !paused && audio > 24 && audio < 40;
  }).toBe(true);

  const positionWhilePlaying = await seekBeforeNotification([0.83, 0.28, 0.79, 0.18]);
  expect(positionWhilePlaying).toBeCloseTo(10.8, 1);
  await expect(mark).toHaveText('Первый');
  await expect.poll(async () => {
    const { audio, shown, paused } = await snapshot();
    return !paused && audio > 10.9 && audio < 20 && Math.abs(audio - shown) < 0.08;
  }).toBe(true);

  const firstWord = page.getByRole('button', { name: 'Первый', exact: true });
  const secondWord = page.getByRole('button', { name: 'Второй', exact: true });
  await firstWord.focus();
  await firstWord.press('ArrowRight');
  await expect(secondWord).toBeFocused();
  await expect(secondWord).toHaveAttribute('tabindex', '0');
  await secondWord.press('Enter');
  await expect(mark).toHaveText('Второй');
  await expect.poll(async () => {
    const { audio, paused } = await snapshot();
    return !paused && audio >= 20 && audio < 40;
  }).toBe(true);

  const thumbPositions = await page.evaluate(() => new Promise<number[]>(resolve => {
    const thumb = document.querySelector('[data-slot="voice-note-cursor"]')!;
    const positions: number[] = [];
    function sample() {
      positions.push(thumb.getBoundingClientRect().left);
      if (positions.length === 8) resolve(positions);
      else requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
  }));
  expect(thumbPositions).toEqual([...thumbPositions].sort((first, second) => first - second));

  // The media clock can run from the new target while the browser still reports a seek in progress.
  await page.locator('audio').evaluate(audio => {
    Object.defineProperty(audio, 'seeking', { configurable: true, get: () => true });
  });
  const positionBeforeWord = await seekBeforeNotification([0.72, 0.15, 19.8 / 60]);
  expect(positionBeforeWord).toBeCloseTo(19.8, 1);
  await expect.poll(async () => {
    const { audio, shown, paused } = await snapshot();
    return !paused && audio > 20.12 && audio < 40 && Math.abs(audio - shown) < 0.08;
  }).toBe(true);
  await expect(mark).toHaveText('Второй');
  await page.locator('audio').evaluate(audio => { Reflect.deleteProperty(audio, 'seeking'); });
});

test('recorded sound survives a pause, a saved draft and a reload', async ({ page }) => {
  await useTestMicrophone(page);
  await startFromHome(page);
  const recorder = page.getByTestId('recorder-page');
  const draftUrl = page.url();
  const title = recorder.getByRole('textbox', { name: 'Название записи' });
  const space = recorder.getByRole('combobox', { name: /^Пространство:/ });
  const folder = recorder.getByRole('button', { name: /^Папка:/ });
  await expect(folder).toHaveAccessibleName('Папка: Без папки');
  await expect(folder).toHaveAttribute('data-content-mode', 'iconOnly');
  await title.fill('Запись с микрофона');
  await title.press('Enter');
  await space.click();
  const panel = page.getByRole('dialog', { name: 'Выбрать пространство', exact: true });
  const projectSpace = panel.getByRole('option', { name: 'Проектный комитет', exact: true });
  await expect(projectSpace).toBeVisible();
  const searchSpace = panel.getByRole('combobox', { name: 'Поиск пространства' });
  await expect(searchSpace).toBeFocused();
  await searchSpace.fill('Проектный комитет');
  await projectSpace.click();
  await expect(panel).toBeHidden();
  await expect(space).toHaveAccessibleName('Пространство: Проектный комитет');
  await folder.click();
  await page.getByRole('menuitemradio', { name: 'Планирование', exact: true }).click();
  await expect(folder).toContainText('Планирование');
  await folder.focus();
  await folder.press('Enter');
  await expect(page.getByRole('menuitemradio', { name: 'Планирование', exact: true })).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(folder).toBeFocused();
  await expect(recorder.getByRole('status')).toHaveText('Идёт запись');
  await expect(recorder.getByRole('timer')).toHaveText('00:01');
  await recorder.getByRole('button', { name: 'Пауза', exact: true }).click();
  await expect(recorder.getByRole('status')).toHaveText('Запись на паузе');
  expect(await page.evaluate(() => (Reflect.get(window, 'latestRecorderTrack') as MediaStreamTrack).readyState)).toBe('ended');
  await recorder.getByRole('button', { name: 'Продолжить', exact: true }).click();
  await expect(recorder.getByRole('status')).toHaveText('Идёт запись');
  await page.getByRole('button', { name: 'Назад по истории', exact: true }).click();
  const exit = page.getByRole('dialog', { name: 'Что сделать с записью?' });
  await exit.getByRole('button', { name: /Сохранить черновик и выйти/ }).click();
  await expect(recorder).toHaveCount(0);

  await page.goto(draftUrl);
  await page.reload();
  await expect(title).toHaveValue('Запись с микрофона');
  await expect(space).toHaveAccessibleName('Пространство: Проектный комитет');
  await expect(folder).toContainText('Планирование');
  await expect(recorder.getByRole('status')).toHaveText('Запись на паузе');
  await recorder.getByRole('button', { name: 'Продолжить', exact: true }).click();
  await expect(recorder.getByRole('status')).toHaveText('Идёт запись');
  await expect(recorder.getByRole('timer')).toHaveText('00:02');
  await recorder.getByRole('button', { name: 'Завершить', exact: true }).click();
  await expect(page).toHaveURL(/#\/records\/.+\/summary$/);
  await expect(page.getByRole('heading', { name: 'Запись с микрофона', exact: true })).toBeVisible();
  await page.reload();

  const dock = page.getByTestId('player-dock');
  await dock.getByRole('button', { name: 'Воспроизвести запись' }).click();
  const audio = page.locator('audio');
  await expect.poll(() => audio.evaluate(element => (element as HTMLAudioElement).currentTime)).toBeGreaterThan(0);
  const saved = await audio.evaluate(async element => {
    const response = await fetch((element as HTMLAudioElement).src);
    const wav = new DataView(await response.arrayBuffer());
    let peak = 0;
    for (let byte = 44; byte < wav.byteLength; byte += 2) peak = Math.max(peak, Math.abs(wav.getInt16(byte, true)));
    return { type: response.headers.get('content-type'), duration: (element as HTMLAudioElement).duration, peak };
  });
  expect(saved).toMatchObject({ type: 'audio/wav' });
  expect(saved.duration).toBeGreaterThanOrEqual(2);
  expect(saved.peak).toBeGreaterThan(100);
  const recordUrl = page.url();
  await page.getByRole('button', { name: 'Действия', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Удалить запись' }).click();
  await page.getByRole('dialog', { name: 'Удалить запись?' }).getByRole('button', { name: 'Удалить запись', exact: true }).click();
  await expect(page).not.toHaveURL(recordUrl);
  const audioChunks = await page.evaluate(async () => new Promise<number>((resolve, reject) => {
    const open = indexedDB.open('thesis-dictaphone', 1);
    open.onsuccess = () => {
      const request = open.result.transaction('audio').objectStore('audio').count();
      request.onsuccess = () => { resolve(request.result); open.result.close(); };
      request.onerror = () => reject(request.error);
    };
    open.onerror = () => reject(open.error);
  }));
  expect(audioChunks).toBe(0);
});

for (const action of ['Завершить', 'Пауза']) {
  test(`late audio transaction failure on ${action} keeps the committed draft and allows recovery`, async ({ page }) => {
    let requests = 0;
    await page.route(transcriptionRoute, route => {
      requests++;
      return route.fulfill({ status: 422, json: { error: 'Речь не распознана.' } });
    });
    await useTestMicrophone(page);
    await page.goto('/?preview=1#/records');
    await page.getByRole('button', { name: 'Записать', exact: true }).click();
    const recorder = page.getByTestId('recorder-page');
    const timer = recorder.getByRole('timer');
    await expect(timer).toHaveText('00:01');
    const draftUrl = page.url();

    // Fail one real IndexedDB write. Deliver its rejection only after stop has
    // released the microphone, independently of the size of the final PCM block.
    await page.evaluate(() => new Promise<void>(resolve => {
      const add = IDBObjectStore.prototype.add;
      IDBObjectStore.prototype.add = function (...args) {
        const request = add.apply(this, args);
        if (this.name !== 'audio') return request;
        IDBObjectStore.prototype.add = add;
        const tx = this.transaction;
        tx.addEventListener('abort', event => {
          event.stopImmediatePropagation();
          Reflect.set(window, 'notifyAudioAbort', () => tx.dispatchEvent(new Event('abort')));
          resolve();
        }, { once: true });
        request.onsuccess = () => tx.abort();
        return request;
      };
    }));
    const savedTime = await timer.innerText();
    await recorder.getByRole('button', { name: action, exact: true }).click();
    await page.waitForFunction(() => (Reflect.get(window, 'latestRecorderTrack') as MediaStreamTrack).readyState === 'ended');
    await page.evaluate(() => Reflect.get(window, 'notifyAudioAbort')());
    await expect(recorder.getByRole('alert')).toContainText('Не удалось сохранить последнюю часть записи');
    await expect(recorder.getByRole('status')).toHaveText('Запись на паузе');
    await expect(timer).toHaveText(savedTime);
    await expect(page).toHaveURL(draftUrl);
    await expect(page.getByText('Аудиозапись сохранена, готовим материалы')).toHaveCount(0);
    expect(requests).toBe(0);

    if (action === 'Пауза') {
      await recorder.getByRole('button', { name: 'Продолжить', exact: true }).click();
      await expect(recorder.getByRole('alert')).toHaveCount(0);
      await expect(timer).not.toHaveText(savedTime);
    }
    await recorder.getByRole('button', { name: 'Завершить', exact: true }).click();
    await expect(page).toHaveURL(/#\/records\/.+\/summary$/);
    await expect(page.getByTestId('player-dock')).toBeVisible();
    await expect.poll(() => requests).toBe(1);
  });
}

test('permission denial leaves an editable draft and permits a retry', async ({ page }) => {
  await page.setViewportSize({ width: 740, height: 900 });
  await useTestMicrophone(page, true);
  await startFromHome(page);
  const recorder = page.getByTestId('recorder-page');
  await expect(recorder.getByRole('alert')).toContainText('Доступ к микрофону отклонён');
  await expect(recorder.getByRole('timer')).toHaveText('00:00');
  await expect(recorder.getByRole('button', { name: 'Завершить', exact: true })).toBeDisabled();
  const title = recorder.getByRole('textbox', { name: 'Название записи' });
  await title.fill('Черновик после ошибки');
  await recorder.getByRole('button', { name: 'Включить микрофон' }).click();
  await expect(recorder.getByRole('status')).toHaveText('Идёт запись');
  await expect(recorder.getByRole('timer')).toHaveText('00:01');
  await recorder.getByRole('button', { name: 'Заново', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Начать запись заново?' })).toBeVisible();
  await page.getByRole('button', { name: 'Начать заново', exact: true }).click();
  await expect(recorder.getByRole('status')).toHaveText('Идёт запись');
  await expect(recorder.getByRole('timer')).toHaveText('00:00');
  await expect(title).toHaveValue('Черновик после ошибки');
  await expect(recorder.getByRole('timer')).toHaveText('00:01');
  await page.getByRole('button', { name: 'Назад по истории', exact: true }).click();
  await page.getByRole('dialog', { name: 'Что сделать с записью?' })
    .getByRole('button', { name: /Завершить и сохранить/ }).click();
  await expect(page.getByRole('heading', { name: 'Черновик после ошибки', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Речь не обнаружена', exact: true })).toBeVisible();
  await expect(page.getByTestId('player-dock').getByRole('button', { name: 'Воспроизвести запись' })).toBeEnabled();
});

test('HTTP 429 on summary preserves the transcript across reload and retries only the summary', async ({ page }) => {
  test.setTimeout(50_000);
  const transcript = 'Подписать договор в пятницу.';
  const limit = 'Достигнут общий дневной лимит прототипа. Новые запросы будут доступны после полуночи по Москве.';
  const result = 'Договор подпишут в пятницу.';
  const requests: string[] = [];
  await page.route(transcriptionRoute, route => {
    requests.push('speech');
    return route.fulfill({ json: { transcript } });
  });
  await page.route('**/api/thesis-assistant/answer', route => {
    expect(route.request().postDataJSON().sources).toEqual([
      expect.objectContaining({ material: 'transcript', text: transcript }),
    ]);
    const first = !requests.includes('summary');
    requests.push('summary');
    if (first) return route.fulfill({ status: 429, json: { error: limit } });
    return route.fulfill({
      contentType: 'application/x-ndjson',
      body: [ { type: 'delta', text: result }, { type: 'done', recordIds: [] } ].map(event => JSON.stringify(event)).join('\n') + '\n',
    });
  });
  await useTestMicrophone(page);
  await page.goto('/?preview=1#/records');
  await page.getByRole('button', { name: 'Записать', exact: true }).click();
  const recorder = page.getByTestId('recorder-page');
  await expect(recorder.getByRole('timer')).toHaveText('00:01');
  await recorder.getByRole('button', { name: 'Пауза', exact: true }).click();
  await expect(recorder.getByRole('log')).toHaveText(transcript);
  await recorder.getByRole('button', { name: 'Завершить', exact: true }).click();
  await expect(page.getByText(limit)).toBeVisible();
  await page.reload();
  await expect(page.getByText(limit)).toBeVisible();
  await page.getByRole('tab', { name: /^Транскрипция/ }).click();
  await expect(page.locator('.transcript-segment p')).toHaveText([transcript]);
  expect(requests).toEqual(['speech', 'summary']);
  await page.getByRole('tab', { name: /^Обзор/ }).click();
  await page.getByRole('button', { name: 'Повторить создание резюме', exact: true }).click();
  await expect(page.getByText(result, { exact: true })).toBeVisible();
  expect(requests).toEqual(['speech', 'summary', 'summary']);
});

test('finishing starts recognition, shows the transcript during summary and retries only the failed stage', async ({ page }) => {
  await useTestMicrophone(page);
  let releaseSpeech!: () => void;
  const speechPending = new Promise<void>(resolve => { releaseSpeech = resolve; });
  let releaseSummary!: () => void;
  const summaryPending = new Promise<void>(resolve => { releaseSummary = resolve; });
  let speechRequests = 0;
  let summaryRequests = 0;
  const transcript = 'Пилот начинается в понедельник. Анна подготовит список участников до пятницы.';
  await page.route(transcriptionRoute, async route => {
    speechRequests++;
    const request = route.request();
    expect(request.headers()['content-type']).toBe('audio/wav');
    expect(request.postDataBuffer()?.subarray(0, 4).toString()).toBe('RIFF');
    await speechPending;
    await route.fulfill({ json: { transcript } });
  });
  await page.route('**/api/thesis-assistant/answer', async route => {
    summaryRequests++;
    expect(route.request().postDataJSON().sources).toEqual([
      expect.objectContaining({ material: 'transcript', text: transcript }),
    ]);
    if (summaryRequests === 1) {
      await summaryPending;
      return route.fulfill({ status: 502, json: { error: 'Тестовый сбой резюме.' } });
    }
    return route.fulfill({
      contentType: 'application/x-ndjson',
      body: [
        { type: 'delta', text: '**Решение.** Пилот начнётся в понедельник.' },
        { type: 'done', recordIds: [] },
      ].map(value => JSON.stringify(value)).join('\n') + '\n',
    });
  });

  await startFromHome(page);
  const recorder = page.getByTestId('recorder-page');
  await expect(recorder.getByRole('timer')).toHaveText('00:01');
  await recorder.getByRole('button', { name: 'Завершить', exact: true }).click();
  await expect(page.getByText('Ожидаем транскрипцию', { exact: true })).toBeVisible();
  await expect.poll(() => speechRequests).toBe(1);
  expect(summaryRequests).toBe(0);
  releaseSpeech();
  await expect(page.getByRole('heading', { name: 'Создаём резюме', exact: true })).toBeVisible();
  await page.getByRole('tab', { name: /^Транскрипция/ }).click();
  await expect(page.getByText(transcript, { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: /^Обзор/ }).click();
  releaseSummary();
  await expect(page.getByText('Тестовый сбой резюме.')).toBeVisible();
  await page.getByRole('button', { name: 'Повторить создание резюме', exact: true }).click();
  await expect(page.getByText('Пилот начнётся в понедельник.', { exact: false })).toBeVisible();
  expect(speechRequests).toBe(1);
  expect(summaryRequests).toBe(2);
  await page.reload();
  await expect(page.getByText('Пилот начнётся в понедельник.', { exact: false })).toBeVisible();
  await page.getByRole('tab', { name: /^Транскрипция/ }).click();
  await expect(page.getByText(transcript, { exact: true })).toBeVisible();
});
