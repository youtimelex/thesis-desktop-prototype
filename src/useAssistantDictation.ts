import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { transcribeDictation, type AssistantConnection } from './assistantApi.ts';

type Dictation =
  | { phase: 'starting' | 'processing' }
  | { phase: 'listening'; samples: readonly number[] }
  | { phase: 'review'; transcript: string };

type Recording = {
  controller: AbortController;
  recorder?: MediaRecorder;
  stream?: MediaStream;
  context?: AudioContext;
  frame?: number;
  deadline?: number;
  discard?: () => void;
};

const formats = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'];
const waveformSize = 64;
const sampleInterval = 48;

function waveformLevel(rms: number) {
  const decibels = 20 * Math.log10(rms);
  return Math.max(0, Math.min(1, (decibels + 54) / 36));
}

function releaseMicrophone(recording: Recording) {
  window.clearTimeout(recording.deadline);
  if (recording.frame !== undefined) cancelAnimationFrame(recording.frame);
  recording.stream?.getTracks().forEach(track => track.stop());
  recording.stream = undefined;
  void recording.context?.close().catch(() => undefined);
  recording.context = undefined;
}

function cancelRecording(recording?: Recording | null) {
  if (!recording) return;
  recording.controller.abort();
  recording.discard?.();
  if (recording.recorder?.state === 'recording') recording.recorder.stop();
  releaseMicrophone(recording);
}

export function useAssistantDictation(dialogId: string | undefined, connection: AssistantConnection | undefined, available: boolean, onTranscript: (text: string) => boolean) {
  const [dictation, setDictation] = useState<Dictation | null>(null);
  const [error, setError] = useState('');
  const current = useRef<Recording | null>(null);
  const target = useRef({ dialogId, available, onTranscript });
  useLayoutEffect(() => {
    target.current = { dialogId, available, onTranscript };
  }, [dialogId, available, onTranscript]);

  const cancel = () => {
    const recording = current.current;
    current.current = null;
    cancelRecording(recording);
    setDictation(null);
    setError('');
  };

  useEffect(() => {
    setDictation(null);
    setError('');
    function onPageHide() {
      if (current.current) cancel();
    }
    function onVisibility() {
      if (document.hidden) onPageHide();
    }
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      const recording = current.current;
      current.current = null;
      cancelRecording(recording);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [dialogId, connection, available]);

  function finish() {
    const recording = current.current;
    if (recording?.recorder?.state !== 'recording') return;
    setDictation({ phase: 'processing' });
    recording.recorder.stop();
    releaseMicrophone(recording);
  }

  async function start() {
    if (!connection || !available || !dialogId || current.current || document.hidden) return;
    setError('');
    const mimeType = typeof MediaRecorder !== 'undefined' && formats.find(type => MediaRecorder.isTypeSupported(type));
    if (!mimeType || !navigator.mediaDevices?.getUserMedia) {
      setError('Этот браузер не поддерживает голосовой ввод.');
      return;
    }
    const recording: Recording = { controller: new AbortController() };
    current.current = recording;
    setDictation({ phase: 'starting' });
    const isCurrent = () => current.current === recording;
    const fail = (message: string) => {
      if (!isCurrent()) return;
      cancel();
      setError(message);
    };

    // Start audio analysis while the microphone button's user activation is still active.
    try {
      recording.context = new AudioContext();
      void recording.context.resume().catch(() => undefined);
    } catch { /* Capture can run without a waveform. */ }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
      if (!isCurrent()) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      recording.stream = stream;
      const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64_000 });
      recording.recorder = recorder;
      const chunks: Blob[] = [];
      let bytes = 0;
      let peakLevel = 0;
      let sampled = false;
      recording.discard = () => { chunks.length = 0; };
      recorder.ondataavailable = ({ data }) => {
        if (!isCurrent() || !data.size) return;
        bytes += data.size;
        if (bytes > 2_000_000) fail('Диктовка слишком длинная. Запишите более короткий фрагмент.');
        else chunks.push(data);
      };
      recorder.onerror = () => fail('Не удалось записать звук. Попробуйте ещё раз.');
      for (const track of stream.getAudioTracks()) {
        track.addEventListener('ended', () => fail('Микрофон отключился. Попробуйте ещё раз.'), { once: true });
      }
      recorder.onstop = async () => {
        if (!isCurrent()) return;
        releaseMicrophone(recording);
        setDictation({ phase: 'processing' });
        const audio = new Blob(chunks, { type: recorder.mimeType || mimeType });
        chunks.length = 0;
        if (!audio.size || (sampled && peakLevel < 0.003)) {
          fail('Речь не распознана. Проверьте микрофон и попробуйте ещё раз.');
          return;
        }
        try {
          const transcript = await transcribeDictation(connection, audio, recording.controller.signal);
          if (!isCurrent() || target.current.dialogId !== dialogId || !target.current.available) return;
          current.current = null;
          setDictation(target.current.onTranscript(transcript) ? null : { phase: 'review', transcript });
        } catch (cause) {
          fail(cause instanceof TypeError ? 'Сервис распознавания недоступен. Попробуйте ещё раз.'
            : cause instanceof Error ? cause.message : 'Не удалось распознать речь. Попробуйте ещё раз.');
        }
      };
      recorder.start(1000);
      let levels: number[] = [];
      setDictation({ phase: 'listening', samples: levels });
      recording.deadline = window.setTimeout(finish, 45_000);

      // Capture works even where the browser cannot drive a waveform.
      try {
        const context = recording.context;
        if (!context) return;
        const analyser = context.createAnalyser();
        context.createMediaStreamSource(stream).connect(analyser);
        const audio = new Float32Array(analyser.fftSize);
        let lastUpdate = 0;
        function measure(now: number) {
          if (!isCurrent() || recorder.state !== 'recording') return;
          if (now - lastUpdate >= sampleInterval && analyser.context.state === 'running') {
            lastUpdate = now;
            analyser.getFloatTimeDomainData(audio);
            const rms = Math.sqrt(audio.reduce((sum, sample) => sum + sample * sample, 0) / audio.length);
            sampled = true;
            peakLevel = Math.max(peakLevel, rms);
            levels = [...levels.slice(1 - waveformSize), waveformLevel(rms)];
            setDictation({ phase: 'listening', samples: levels });
          }
          recording.frame = requestAnimationFrame(measure);
        }
        recording.frame = requestAnimationFrame(measure);
      } catch { /* Recording continues without the waveform. */ }
    } catch (cause) {
      const name = cause instanceof Error ? cause.name : '';
      fail(name === 'NotAllowedError' ? 'Доступ к микрофону отклонён. Разрешите его для этой страницы.'
        : name === 'NotFoundError' ? 'Микрофон не найден. Подключите его и попробуйте ещё раз.'
        : 'Не удалось включить микрофон. Проверьте, что он доступен.');
    }
  }

  return { dictation, error, start, finish, cancel };
}
