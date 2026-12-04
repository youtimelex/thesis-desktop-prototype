import { useEffect, useRef, useState } from 'react';
import workletUrl from './recorder-worklet.js?url';
import { appendLocalAudio, audioLockName, captureSampleRate, localAudioDuration } from './local-audio.ts';
import { microphoneError, requestMicrophone, stopMicrophone } from './microphone.ts';

export type CapturedBlock = { pcm: ArrayBuffer; start: number };
type AudioSubscriber = { append: (block: CapturedBlock) => void; finish: () => void };

function captureAudio(startSeconds: number) {
  const recent: CapturedBlock[] = [];
  let subscriber: AudioSubscriber | undefined;
  let seconds = startSeconds;
  let ended = false;
  return {
    subscribe(next: AudioSubscriber) {
      if (ended) return () => {};
      subscriber = next;
      recent.forEach(next.append);
      return () => { if (subscriber === next) subscriber = undefined; };
    },
    append(pcm: ArrayBuffer) {
      const block = { pcm, start: seconds };
      seconds += pcm.byteLength / (captureSampleRate * 2);
      recent.push(block);
      if (recent.length > 4) recent.shift();
      subscriber?.append(block);
    },
    finish() {
      ended = true;
      recent.length = 0;
      subscriber?.finish();
      subscriber = undefined;
    },
  };
}

export type RecorderAudio = Pick<ReturnType<typeof captureAudio>, 'subscribe'>;
type Capture = {
  id: string;
  phase: 'starting' | 'recording' | 'saving' | 'paused';
  analyser?: AnalyserNode;
  audio?: RecorderAudio;
  error?: string;
};
type Session = {
  id: string;
  context?: AudioContext;
  stream?: MediaStream;
  node?: AudioWorkletNode;
  audio?: ReturnType<typeof captureAudio>;
  writes: Promise<void>;
  flush?: () => void;
  stopping?: Promise<void>;
  unlock?: () => void;
  seconds: number;
  failed: boolean;
};

function release(session: Session) {
  session.node?.port.close();
  session.node?.disconnect();
  stopMicrophone(session.stream);
  session.audio?.finish();
  void session.context?.close().catch(() => undefined);
  void session.writes.then(() => session.unlock?.());
  session.flush?.();
}

export function useRecorderCapture(onSaved: (id: string, seconds: number) => void, setPaused: (id: string, paused: boolean) => void) {
  const active = useRef<Session | null>(null);
  const [capture, setCapture] = useState<Capture>();

  useEffect(() => {
    const cleanup = () => {
      const session = active.current;
      active.current = null;
      if (session) release(session);
    };
    const hide = () => {
      const id = active.current?.id;
      cleanup();
      if (id) {
        setPaused(id, true);
        setCapture({ id, phase: 'paused' });
      }
    };
    window.addEventListener('pagehide', hide);
    return () => { window.removeEventListener('pagehide', hide); cleanup(); };
  }, []);

  async function start(id: string) {
    if (active.current) return;
    const session: Session = { id, writes: Promise.resolve(), seconds: 0, failed: false };
    active.current = session;
    setCapture({ id, phase: 'starting' });
    const isCurrent = () => active.current === session;
    const fail = (error: string) => {
      if (!isCurrent()) return;
      session.failed = true;
      active.current = null;
      release(session);
      setPaused(id, true);
      setCapture({ id, phase: 'paused', error });
    };

    if (!navigator.mediaDevices?.getUserMedia || typeof AudioContext === 'undefined' || typeof AudioWorkletNode === 'undefined') {
      fail('Этот браузер не поддерживает запись с микрофона.');
      return;
    }

    try {
      const context = new AudioContext({ sampleRate: captureSampleRate });
      session.context = context;
      void context.resume().catch(() => undefined);
      if (navigator.locks) {
        const acquired = await new Promise<boolean>((resolve, reject) => {
          void navigator.locks.request(audioLockName(id), { ifAvailable: true }, lock => {
            if (!lock || !isCurrent()) { resolve(false); return; }
            return new Promise<void>(unlock => { session.unlock = unlock; resolve(true); });
          }).catch(reject);
        });
        if (!acquired) {
          fail('Черновик уже записывается в другой вкладке.');
          return;
        }
      }
      try {
        session.seconds = await localAudioDuration(id);
      } catch {
        fail('Хранилище аудио недоступно. Проверьте настройки браузера.');
        return;
      }
      if (!isCurrent()) return;
      onSaved(id, session.seconds);
      const stream = await requestMicrophone();
      if (!isCurrent()) { stopMicrophone(stream); return; }
      session.stream = stream;
      await context.audioWorklet.addModule(workletUrl);
      if (!isCurrent()) return;
      const node = new AudioWorkletNode(context, 'thesis-dictaphone', { channelCount: 1 });
      const audio = captureAudio(session.seconds);
      session.node = node;
      session.audio = audio;
      node.port.onmessage = ({ data }: MessageEvent<{ pcm?: ArrayBuffer; stopped?: boolean }>) => {
        if (data.stopped) session.flush?.();
        const pcm = data.pcm;
        if (!isCurrent() || !pcm?.byteLength) return;
        session.writes = session.writes.then(async () => {
          if (session.failed) return;
          await appendLocalAudio(id, pcm);
          session.seconds += pcm.byteLength / (captureSampleRate * 2);
          if (!isCurrent()) return;
          onSaved(id, session.seconds);
        }).catch(() => fail('Не удалось сохранить звук. Ранее сохранённая часть записи доступна.'));
        audio.append(pcm);
      };
      node.onprocessorerror = () => fail('Не удалось записать звук. Попробуйте продолжить.');
      for (const track of stream.getAudioTracks()) {
        track.addEventListener('ended', () => {
          void stop(id, 'Микрофон отключился. Подключите его и продолжите запись.')
            .then(seconds => { onSaved(id, seconds); setPaused(id, true); })
            .catch(error => fail(error instanceof Error ? error.message : 'Не удалось сохранить звук.'));
        }, { once: true });
      }
      const source = context.createMediaStreamSource(stream);
      source.connect(node);
      const analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
      node.connect(context.destination);
      setPaused(id, false);
      setCapture({ id, phase: 'recording', analyser, audio });
    } catch (error) {
      fail(microphoneError(error));
    }
  }

  async function closeSession(session: Session) {
    setCapture({ id: session.id, phase: 'saving', audio: session.audio });
    const node = session.node;
    const flushed = !node || await new Promise<boolean>(resolve => {
      const timeout = window.setTimeout(() => resolve(false), 1500);
      session.flush = () => { window.clearTimeout(timeout); resolve(true); };
      node.port.postMessage('stop');
    });
    if (active.current === session) {
      active.current = null;
      release(session);
    }
    await session.writes;
    if (session.failed || !flushed) throw new Error('Не удалось сохранить последнюю часть записи. Сохранённый фрагмент доступен.');
  }

  async function stop(id: string, warning?: string) {
    const session = active.current;
    if (session?.id === id) {
      session.stopping ??= closeSession(session);
      try { await session.stopping; }
      catch (error) {
        setPaused(id, true);
        setCapture({ id, phase: 'paused', error: error instanceof Error ? error.message : 'Не удалось сохранить звук.' });
        throw error;
      }
    }
    if (warning) setCapture({ id, phase: 'paused', error: warning, audio: session?.audio });
    else setCapture(current => current?.id === id ? { id, phase: 'paused', audio: current.audio } : current);
    return localAudioDuration(id).catch(() => { throw new Error('Не удалось открыть сохранённое аудио.'); });
  }

  return { capture, start, stop };
}
