import { Button, ScrollArea } from '@vini-ds/ui';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { connectAssistantApi } from './assistantApi.ts';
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
  const follow = useRef(true);
  const live = draft.liveTranscript;
  const start = live?.seconds ?? 0;
  const chunks = live?.chunks ?? 0;
  const phase = recorder.capture?.phase;
  const waiting = waitingReason(state.settings);
  const connection = assistantApi.connection;
  const realtime = connection?.recorderRealtime ? connection.base : undefined;
  const partSeconds = realtime && !realtime.startsWith('/') ? connection?.recorderPartSeconds ?? 40 : livePartSeconds;
  const remaining = draft.seconds - start;
  const ready = Boolean(phase && phase !== 'starting' && !recorder.busy && !recorder.error && remaining > 0.00001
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
    if (!ready || !enabled || error || pending || audioCheckpoints.has(draft.id)) return;
    const controller = new AbortController();
    const { signal } = controller;
    const recognize = async (): Promise<AudioCheckpoint> => {
      const part = await readNextLivePart(draft.id, chunks, partSeconds);
      signal.throwIfAborted();
      if (!part) throw new Error('Не удалось прочитать звук из черновика.');
      const end = start + part.seconds;
      let segment;
      if (!part.silent) {
        const api = connection ?? await connectAssistantApi(signal);
        if (!api) throw new Error('Сервис распознавания недоступен.');
        segment = await recognizeSegment(api, part.audio, start, end, `live-${chunks}`, signal, true);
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
    if (element && follow.current) element.scrollTop = element.scrollHeight;
  }, []);
  useLayoutEffect(() => {
    followTranscript();
    if (!live?.segments.length && !hasCaptions) follow.current = true;
  }, [live?.segments, captions, hasCaptions, followTranscript]);

  const empty = waiting ? (waiting === 'wifi' ? 'Распознавание продолжится по Wi-Fi.' : 'Распознавание продолжится при подключении к сети.')
    : pending ? 'Распознаём речь…' : draft.paused ? 'Здесь появится распознанная речь.' : 'Слушаем. Здесь появится текст записи.';
  return <section className="recorder-transcript" aria-label="Транскрипция">
    <ScrollArea className="recorder-transcript-scroll" viewportProps={{
      ref: viewport, className: 'recorder-transcript-viewport', role: 'region', 'aria-label': 'Текст записи', tabIndex: 0,
      onScroll: event => {
        const el = event.currentTarget;
        follow.current = el.scrollHeight - el.clientHeight - el.scrollTop <= 4;
      },
    }}>
      <div className="recorder-transcript-lines vini-text-desktop-body-regular-500" role="log" aria-label="Распознанные фрагменты">
        {saved?.map(segment => <p key={segment.id}>{segment.text}</p>)}
        {captions?.lines.map(line => line.text && (line.complete
          ? <p key={line.id}>{line.text}</p>
          : <PartialCaption key={line.id} text={line.text} onReveal={followTranscript} />))}
      </div>
      {(!hasCaptions && !live?.segments.length || waiting) && !error && <p className="recorder-transcript-hint">{empty}</p>}
    </ScrollArea>
    {error && <div className="recorder-transcript-error"><span role="alert">{error} Записанное аудио хранится в браузере.</span>
      <Button size="400" variant="text" disabled={!enabled} onClick={() => setError('')}>Повторить</Button></div>}
  </section>;
}
