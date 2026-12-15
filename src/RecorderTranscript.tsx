import { Button, ScrollArea } from '@vini-ds/ui';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { livePartSeconds, readNextLivePart } from './local-audio.ts';
import { waitingReason } from './model.ts';
import { useNav } from './navigation.tsx';
import { useStore } from './store.tsx';
import type { AudioCheckpoint, AudioCheckpointJob, Draft } from './types.ts';
import { recognizeSegment } from './useAudioMaterials.ts';
import { useRecorderCaptions } from './useRecorderCaptions.ts';

const captionGraphemes = new Intl.Segmenter('ru', { granularity: 'grapheme' });
const letterIntervalMs = 26;
const maxRevealMs = 230;

function PartialCaption({ text, onReveal }: { text: string; onReveal: () => void }) {
  const [visibleEnds, setVisibleEnds] = useState<number[]>([]);
  const revealed = useRef(0);

  useLayoutEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const reveal = (end: number) => {
      if (end <= revealed.current) return;
      revealed.current = end;
      setVisibleEnds(previous => [...previous, end]);
    };
    if (motion.matches) {
      reveal(text.length);
      return;
    }

    const start = revealed.current;
    const ends = Array.from(captionGraphemes.segment(text.slice(start)), ({ index, segment }) =>
      start + index + segment.length);
    if (!ends.length) return;
    const interval = Math.min(letterIntervalMs, maxRevealMs / ends.length);
    const startedAt = performance.now();
    const step = (now: number) => {
      const count = motion.matches ? ends.length
        : Math.min(ends.length, 1 + Math.floor(Math.max(0, now - startedAt) / interval));
      reveal(ends[count - 1]);
      if (count < ends.length) frame = requestAnimationFrame(step);
    };
    let frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [text]);

  useLayoutEffect(onReveal, [visibleEnds, onReveal]);
  return <p aria-hidden="true" className="recorder-transcript-partial">
    {visibleEnds.map((end, index) => (
      <span key={end} className="recorder-caption-letter">{text.slice(visibleEnds[index - 1] ?? 0, end)}</span>
    ))}
  </p>;
}

export function RecorderTranscript({ draft }: { draft: Draft }) {
  const { assistantApi, dispatch, state, audioCheckpoints } = useStore();
  const { recorder } = useNav();
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const viewport = useRef<HTMLDivElement>(null);
  const transcriptContent = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const scrollSize = useRef<{ height: number; contentHeight: number }>();
  const live = draft.liveTranscript;
  const start = live?.seconds ?? 0;
  const chunks = live?.chunks ?? 0;
  const phase = recorder.capture?.phase;
  const waiting = waitingReason(state.settings);
  const connection = assistantApi.connection;
  const realtime = connection?.recorderRealtime ? connection.base : undefined;
  const partSeconds = realtime && !realtime.startsWith('/') ? connection?.recorderPartSeconds ?? 40 : livePartSeconds;
  const remaining = draft.seconds - start;
  const ready = Boolean(phase && phase !== 'starting' && recorder.canTranscribe && remaining > 0.00001
    && (remaining >= partSeconds || phase === 'paused'));
  const enabled = state.authenticated && state.server?.address === draft.server && !waiting;
  const stream = useRecorderCaptions(recorder.capture?.audio, enabled ? realtime : undefined);
  const captions = stream?.interruptedAt !== undefined && start + 0.00001 >= stream.interruptedAt ? undefined : stream;
  const hasCaptions = Boolean(captions?.lines.some(line => line.text));
  const saved = hasCaptions && captions ? live?.segments.filter(segment => segment.end <= captions.start + 0.00001) : live?.segments;

  useEffect(() => {
    if (draft.seconds === 0) setError('');
  }, [draft.seconds]);

  useEffect(() => () => {
    const checkpoint = audioCheckpoints.get(draft.id);
    if (checkpoint && !checkpoint.handedOff) checkpoint.controller.abort();
  }, [draft.id, enabled, audioCheckpoints]);

  useEffect(() => {
    if (!connection || !ready || !enabled || error || pending || audioCheckpoints.has(draft.id)) return;
    const controller = new AbortController();
    const { signal } = controller;
    const recognize = async (): Promise<AudioCheckpoint> => {
      const part = await readNextLivePart(draft.id, chunks, partSeconds);
      signal.throwIfAborted();
      if (!part) throw new Error('Не удалось прочитать звук из черновика.');
      const end = start + part.seconds;
      let segment;
      if (!part.silent) {
        segment = await recognizeSegment(connection, part.audio, start, end, `live-${chunks}`, signal, true);
      }
      signal.throwIfAborted();
      return { start, end, segment, chunks: chunks + part.chunks };
    };
    const result = recognize().catch(cause => {
      if (!signal.aborted && !checkpoint.handedOff) setError(cause instanceof Error && !(cause instanceof TypeError)
        ? cause.message : 'Не удалось подключиться к сервису распознавания.');
      return undefined;
    });
    const checkpoint: AudioCheckpointJob = { controller, result, handedOff: false };
    audioCheckpoints.set(draft.id, checkpoint);
    setPending(true);
    void result.then(part => {
      if (signal.aborted || checkpoint.handedOff || !part) return;
      const segments = live?.segments ?? [];
      dispatch({ type: 'update-draft', id: draft.id, patch: { liveTranscript: {
        seconds: part.end, chunks: part.chunks, segments: part.segment ? [...segments, part.segment] : segments,
      } } });
    }).finally(() => {
      if (checkpoint.handedOff) return;
      if (audioCheckpoints.get(draft.id) === checkpoint) audioCheckpoints.delete(draft.id);
      setPending(false);
    });
  }, [ready, enabled, error, pending, draft.id, live, chunks, start, partSeconds, connection, dispatch, audioCheckpoints]);

  const followTranscript = useCallback(() => {
    const element = viewport.current;
    if (!element) return;
    scrollSize.current = { height: element.clientHeight, contentHeight: element.scrollHeight };
    if (follow.current) element.scrollTop = element.scrollHeight;
  }, []);
  useLayoutEffect(() => {
    followTranscript();
    if (!live?.segments.length && !hasCaptions) follow.current = true;
  }, [live?.segments, captions, hasCaptions, followTranscript]);
  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const observer = new ResizeObserver(followTranscript);
    observer.observe(element);
    if (transcriptContent.current) observer.observe(transcriptContent.current);
    return () => observer.disconnect();
  }, [followTranscript]);

  const serviceHint = assistantApi.status === 'local' ? 'В этом режиме сохраняется только аудио. Запись останется в браузере.'
    : assistantApi.status === 'disabled' ? 'Распознавание речи отключено на сервере. Аудио сохранится в браузере.'
    : waiting === 'wifi' ? 'Распознавание продолжится по Wi-Fi.'
    : waiting ? 'Распознавание продолжится при подключении к сети.'
    : assistantApi.status === 'checking' ? 'Проверяем доступность распознавания…' : '';
  const issue = serviceHint ? '' : assistantApi.status === 'unavailable' ? 'Сервис распознавания временно недоступен.' : error;
  const empty = pending ? 'Распознаём речь…' : draft.paused ? 'Здесь появится распознанная речь.' : 'Слушаем. Здесь появится текст записи.';
  return <section className="recorder-transcript" aria-label="Транскрипция">
    <ScrollArea className="recorder-transcript-scroll" viewportProps={{
      ref: viewport, className: 'recorder-transcript-viewport', role: 'region', 'aria-label': 'Текст записи', tabIndex: 0,
      onScroll: event => {
        const el = event.currentTarget;
        const size = scrollSize.current;
        // A layout change can move the viewport before the resize observer runs.
        if (size?.height !== el.clientHeight || size.contentHeight !== el.scrollHeight) {
          followTranscript();
          return;
        }
        follow.current = el.scrollHeight - el.clientHeight - el.scrollTop <= 4;
      },
    }}>
      <div ref={transcriptContent}>
        <div className="recorder-transcript-lines vini-text-desktop-body-regular-500" role="log" aria-label="Распознанные фрагменты">
          {saved?.map(segment => <p key={segment.id}>{segment.text}</p>)}
          {captions?.lines.map(line => line.text && (line.complete
            ? <p key={line.id}>{line.text}</p>
            : <PartialCaption key={line.id} text={line.text} onReveal={followTranscript} />))}
        </div>
        {(serviceHint || !hasCaptions && !live?.segments.length) && !issue && <p className="recorder-transcript-hint">{serviceHint || empty}</p>}
        {!issue && <div className="recorder-transcript-tail" aria-hidden="true" />}
      </div>
    </ScrollArea>
    {issue && <div className="recorder-transcript-error"><span role="alert">{issue} Записанное аудио хранится в браузере.</span>
      <Button size="400" variant="text" disabled={!enabled} onClick={() => {
        setError('');
        if (assistantApi.status === 'unavailable') assistantApi.retry();
      }}>Повторить</Button></div>}
  </section>;
}
