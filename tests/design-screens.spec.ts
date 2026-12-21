import { join } from 'node:path';
import { test, expect, type Page } from './acceptance-test.ts';
import { matrix } from '../design-review/matrix.mjs';

const captureTime = new Date('2026-12-31T00:30:00+03:00');

async function prepareRecorder(page: Page) {
  // LiveWaveform deliberately flattens under reduced motion. Drive actual sampling
  // with a virtual clock and deterministic input, then capture the paused UI.
  await page.clock.install({ time: new Date(captureTime.getTime() - 60_000) });
  await page.clock.pauseAt(captureTime);
  await page.addInitScript(() => {
    navigator.mediaDevices.enumerateDevices = async () => [];
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext();
      const { stream } = context.createMediaStreamDestination();
      const [track] = stream.getAudioTracks();
      Object.defineProperty(track, 'label', { value: 'Тестовый микрофон' });
      const stop = track.stop.bind(track);
      track.stop = () => { stop(); void context.close(); };
      return stream;
    };
    // AudioWorklet has its own wall clock. Supply a fixed PCM duration to the
    // real recorder and storage, independent of the speed of the CI runner.
    Object.assign(window, { AudioWorkletNode: class extends GainNode {
      readonly port: MessagePort;
      constructor(context: AudioContext) {
        super(context);
        const { port1, port2 } = new MessageChannel();
        this.port = port1;
        port2.postMessage({ pcm: new Int16Array(5 * context.sampleRate).buffer });
        port2.onmessage = () => port2.postMessage({ stopped: true });
      }
    } });
    let tick = 0;
    AnalyserNode.prototype.getFloatTimeDomainData = samples => {
      const envelope = Math.abs(Math.sin(++tick / 11) * Math.sin(tick / 4));
      samples.fill(0.002 + 0.6 * envelope ** 2);
    };
  });
}

async function showState(page: Page, id: string) {
  switch (id) {
    case 'recorder': {
      await page.getByRole('button', { name: 'Записать', exact: true }).click();
      const recorder = page.getByTestId('recorder-page');
      await expect(recorder.getByRole('timer')).toHaveText('00:05');
      const waveform = recorder.locator('[data-slot="live-waveform"]');
      await expect(waveform).toHaveAttribute('data-state', 'active');
      await page.clock.runFor(5000);
      await recorder.getByRole('button', { name: 'Пауза', exact: true }).click();
      await expect(recorder.getByRole('status')).toHaveText('Запись на паузе');
      await page.clock.runFor(1000);
      await page.clock.resume();
      await expect.poll(() => waveform.evaluate(root => {
        const track = root.getBoundingClientRect();
        return Array.from(root.querySelectorAll('[data-slot="waveform-bar"]'), bar => bar.getBoundingClientRect())
          .some(bar => bar.left >= track.left && bar.right <= track.right && bar.height > track.height / 2);
      })).toBe(true);
      break;
    }
    case 'assistant': {
      await expect(page.getByTestId('assistant-answer').locator('p').first()).toBeVisible();
      await expect(page.getByRole('textbox', { name: 'Вопрос Ассистенту' })).toBeFocused();
      break;
    }
    case 'menu': {
      await page.getByRole('button', { name: 'Сортировка: Сначала новые' }).click();
      await expect(page.getByRole('menuitemradio', { name: 'Сначала новые' })).toBeChecked();
      break;
    }
    case 'popover': {
      await page.getByRole('combobox', { name: /^Пространство:/ }).click();
      const panel = page.getByRole('dialog', { name: 'Выбрать пространство' });
      await expect(panel.getByRole('option', { name: 'Проектный комитет', exact: true })).toBeVisible();
      await expect(panel.getByRole('combobox', { name: 'Поиск пространства' })).toBeFocused();
      break;
    }
    case 'empty': {
      const search = page.getByRole('searchbox', { name: 'Поиск: Все записи' });
      await search.fill('Обсуждение командировки');
      await expect(page.getByRole('heading', { name: 'Ничего не найдено' })).toBeVisible();
      await expect(search).toBeFocused();
      break;
    }
    case 'dialog': {
      await page.getByRole('button', { name: 'Создать пространство', exact: true }).click();
      const form = page.getByRole('dialog', { name: 'Новое пространство' });
      await form.getByRole('textbox', { name: 'Название пространства' }).fill('Проектная группа');
      await expect(form.getByRole('button', { name: 'Создать пространство' })).toBeEnabled();
      break;
    }
  }
}

for (const { id, key, route, ready, width, height, theme } of matrix) {
  test(key, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: id === 'recorder' ? 'no-preference' : 'reduce' });
    if (id === 'recorder') await prepareRecorder(page);
    else await page.clock.setFixedTime(captureTime);
    await page.addInitScript(settings => {
      localStorage.setItem('thesis-vini-home-appearance-v1', JSON.stringify(settings));
    }, { theme, language: 'ru', colorway: 'orange', presetBrandMain: false });
    await page.goto('/?preview=1#/' + route);
    await expect(page.locator(ready).first()).toBeVisible();
    await showState(page, id);
    await page.mouse.move(0, 0);
    // Let font-dependent grid tracks and the selected theme reach the compositor.
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    });
    await page.screenshot({
      path: join(process.env.DESIGN_SHOTS!, key + '.png'),
      animations: 'disabled', caret: 'hide', scale: 'css',
    });
  });
}
