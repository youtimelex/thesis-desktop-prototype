import { useEffect, useRef, useState, type Dispatch } from 'react';
import { diarizeAudio, summarizeAudioText, transcribeAudioPart, type AssistantConnection, type SpeakerTurn } from './assistantApi.ts';
import { checkAssistantApi } from './assistantConnection.ts';
import { assistantSourceBudget } from './assistantContext.ts';
import { readAudioParts, readLocalAudio } from './local-audio.ts';
import { UNKNOWN_SPEAKER, waitingReason, type Action, type AudioMaterialEvent } from './model.ts';
import type { AppState, AudioCheckpointJob, Recording, Segment, TranscriptWord, TranscriptWordUpdate } from './types.ts';

async function reconnectAudio(signal: AbortSignal) {
  const service = await checkAssistantApi(signal);
  signal.throwIfAborted();
  if (service.status === 'connected') return service.connection;
  if (service.status === 'local') throw new Error('В этом режиме доступна только аудиозапись.');
  if (service.status === 'disabled') throw new Error('Распознавание речи отключено на сервере.');
  throw new Error('Сервис распознавания временно недоступен. Повторите попытку.');
}

function summaryBatches(parts: string[]) {
  const batches: string[] = [];
  let batch = '';
  for (const part of parts) {
    if (batch.length + part.length + 2 > assistantSourceBudget) {
      batches.push(batch);
      batch = '';
    }
    batch = batch ? `${batch}\n\n${part}` : part;
  }
  if (batch) batches.push(batch);
  return batches;
}

async function buildSummary(connection: AssistantConnection, record: Recording, transcript: Segment[], signal: AbortSignal) {
  let batches = summaryBatches(transcript.map(segment => segment.text));
  while (batches.length > 1) {
    const notes = [];
    for (const batch of batches) {
      notes.push(await summarizeAudioText(connection, record, batch, false, signal));
    }
    batches = summaryBatches(notes);
  }
  return summarizeAudioText(connection, record, batches[0], true, signal);
}

function wordsOnRecordingTimeline(words: TranscriptWord[] | undefined, start: number, end: number) {
  return words?.filter(word => start + word.start < end)
    .map(word => ({ ...word, start: start + word.start, end: Math.min(end, start + word.end) }));
}

export async function recognizeSegment(connection: AssistantConnection, audio: Blob, start: number, end: number, id: string, signal: AbortSignal, livePreview = false): Promise<Segment | undefined> {
  const speech = await transcribeAudioPart(connection, audio, signal, livePreview);
  if (!speech) return;
  const words = wordsOnRecordingTimeline(speech.words, start, end);
  return { id, speaker: UNKNOWN_SPEAKER, color: '', start, end, text: speech.text, ...(words?.length ? { words } : {}) };
}

const speechLetters = /[\p{L}\p{N}]\p{M}*/gu;
const speechTokens = /(?:[\p{L}\p{N}]\p{M}*)+/gu;
const normalized = (text: string) => text.normalize('NFC').toLocaleLowerCase('ru');
const lexicalText = (text: string) => normalized([...text.matchAll(speechLetters)].map(match => match[0]).join(''));

function uniqueContexts(tokens: RegExpMatchArray[]) {
  const positions = new Map<string, number>();
  const keys = tokens.map(token => normalized(token[0]));
  for (let i = 0; i + 2 < keys.length; i++) {
    const key = keys.slice(i, i + 3).join(' ');
    positions.set(key, positions.has(key) ? -1 : i);
  }
  return positions;
}

function remapFromUniqueContexts<T extends { from: number; to: number }>(words: T[], recognized: string, saved: string) {
  const incoming = [...recognized.matchAll(speechTokens)];
  const existing = [...saved.matchAll(speechTokens)];
  const matches = uniqueContexts(existing);
  const pairs = new Map<number, number>();
  for (const [key, i] of uniqueContexts(incoming)) {
    const match = matches.get(key);
    if (i < 0 || match === undefined || match < 0) continue;
    for (let offset = 0; offset < 3; offset++) {
      const current = pairs.get(i + offset);
      if (current !== undefined && current !== match + offset) return [];
      pairs.set(i + offset, match + offset);
    }
  }

  const ordered = [...pairs].sort(([a], [b]) => a - b);
  if (ordered.some(([, match], i) => i > 0 && match <= ordered[i - 1][1])) return [];
  const starts = new Map(ordered.map(([i, j]) => [incoming[i].index, existing[j].index]));
  const ends = new Map(ordered.map(([i, j]) => [incoming[i].index + incoming[i][0].length, existing[j].index + existing[j][0].length]));
  return words.flatMap(word => {
    const from = starts.get(word.from);
    const to = ends.get(word.to);
    if (from === undefined || to === undefined || lexicalText(saved.slice(from, to)) !== lexicalText(recognized.slice(word.from, word.to))) return [];
    return [{ ...word, from, to }];
  });
}

function remapWordOffsets<T extends { from: number; to: number }>(words: T[], recognized: string, saved: string) {
  const incoming = [...recognized.matchAll(speechLetters)];
  const existing = [...saved.matchAll(speechLetters)];
  if (incoming.length !== existing.length || incoming.some((character, i) => normalized(character[0]) !== normalized(existing[i][0]))) {
    return remapFromUniqueContexts(words, recognized, saved);
  }

  const starts = new Map(incoming.map((match, i) => [match.index, existing[i].index]));
  const ends = new Map(incoming.map((match, i) => [match.index + match[0].length, existing[i].index + existing[i][0].length]));
  return words.flatMap(word => {
    const from = starts.get(word.from);
    const to = ends.get(word.to);
    return from === undefined || to === undefined ? [] : [{ ...word, from, to }];
  });
}

function joinTranscript(parts: { text: string }[]) {
  let text = '';
  const offsets = parts.map(part => {
    if (text) text += '\n';
    const from = text.length;
    text += part.text;
    return from;
  });
  return { text, offsets };
}

function labelSpeakers(transcript: Segment[], turns: SpeakerTurn[]) {
  const saved = joinTranscript(transcript);
  const recognized = joinTranscript(turns);
  const names = new Map<string, string>();
  const recognizedWords = turns.flatMap((turn, index) => {
    if (!names.has(turn.speaker)) names.set(turn.speaker, `Спикер ${names.size + 1}`);
    const offset = recognized.offsets[index];
    return [...turn.text.matchAll(speechTokens)].map(token => ({
      from: offset + token.index, to: offset + token.index + token[0].length, turn,
    }));
  });
  const lexicalTurns = new Map(remapWordOffsets(recognizedWords, recognized.text, saved.text).map(word => [word.from, word.turn]));

  return transcript.flatMap((segment, index) => {
    const boundaries: { from: number; start: number; speaker: string }[] = [];
    const timingByOffset = new Map(segment.words?.map(word => [word.from, word]));
    const nearbyTurns = turns.filter(turn => turn.start < segment.end && turn.end > segment.start);
    for (const token of segment.text.matchAll(speechTokens)) {
      const word = timingByOffset.get(token.index);
      const midpoint = word ? (word.start + word.end) / 2 : undefined;
      const acousticTurns = midpoint === undefined ? [] : nearbyTurns.filter(turn => turn.start <= midpoint && midpoint < turn.end);
      const lexicalTurn = lexicalTurns.get(saved.offsets[index] + token.index);
      const turn = acousticTurns.length === 1 ? acousticTurns[0] : lexicalTurn;
      const speaker = turn && names.get(turn.speaker);
      if (!speaker) continue;

      const last = boundaries.at(-1);
      if (!last) {
        boundaries.push({ from: 0, start: segment.start, speaker });
      } else if (last.speaker !== speaker) {
        const start = word?.start ?? turn.start;
        if (start > last.start && start < segment.end) boundaries.push({ from: token.index, start, speaker });
      }
    }
    if (!boundaries.length) return [segment];

    return boundaries.map(({ from, start, speaker }, i) => {
      const next = boundaries[i + 1];
      const text = segment.text.slice(from, next?.from).trimEnd();
      const words = segment.words?.filter(word => word.from >= from && word.to <= from + text.length)
        .map(word => ({ ...word, from: word.from - from, to: word.to - from }));
      return {
        ...segment, id: i === 0 ? segment.id : `${segment.id.split('-speaker-')[0]}-speaker-${start}`,
        speaker, start, end: next?.start ?? segment.end, text, words,
      };
    });
  });
}

export async function alignSavedAudioWords(record: Recording, signal: AbortSignal, connection?: AssistantConnection): Promise<TranscriptWordUpdate[]> {
  const { audioId } = record;
  if (!audioId) return [];
  const run = async () => {
    signal.throwIfAborted();
    const api = connection ?? await reconnectAudio(signal);
    const parts = await readAudioParts(audioId, 0, record.transcript);
    if (!parts.length) throw new Error('Сохранённое аудио недоступно в этом браузере.');
    const updates: TranscriptWordUpdate[] = [];
    for (const { audio, start, end } of parts) {
      const segments = record.transcript.filter(segment => segment.start >= start - 0.000001 && segment.end <= end + 0.001 && segment.start < end - 0.000001);
      if (!segments.some(segment => !segment.words?.length)) continue;
      signal.throwIfAborted();
      const speech = await transcribeAudioPart(api, audio, signal);
      if (!speech?.words?.length) continue;
      const saved = joinTranscript(segments);
      const aligned = wordsOnRecordingTimeline(remapWordOffsets(speech.words, speech.text, saved.text), start, end) ?? [];
      segments.forEach((segment, index) => {
        if (segment.words?.length) return;
        const from = saved.offsets[index];
        const words = aligned.filter(word => word.from >= from && word.to <= from + segment.text.length)
          .map(word => ({ ...word, from: word.from - from, to: word.to - from }));
        if (words.length) updates.push({ segmentId: segment.id, text: segment.text, words });
      });
    }
    return updates;
  };
  if (!navigator.locks) return run();
  return navigator.locks.request(`thesis-audio-materials:${audioId}`, { ifAvailable: true }, lock => {
    if (!lock) throw new Error('Обработка этой записи уже идёт.');
    return run();
  });
}

async function processAudio(record: Recording, connection: AssistantConnection, signal: AbortSignal, emit: (event: AudioMaterialEvent) => void) {
  if (!record.audioId || !record.processing) return;
  let transcript = record.transcript;
  if (record.processing.phase === 'transcription') {
    const startSeconds = record.processing.audioStart ?? 0;
    const parts = await readAudioParts(record.audioId, startSeconds, [], record.processing.compactAudio);
    if (!parts.length && !startSeconds) throw new Error('Сохранённое аудио недоступно в этом браузере.');
    transcript = [...transcript];
    for (let index = record.processing.ticks; index < parts.length; index++) {
      const { audio, start, end } = parts[index];
      signal.throwIfAborted();
      const segment = await recognizeSegment(connection, audio, start, end, `audio-${index}`, signal);
      if (segment) transcript.push(segment);
      emit({ type: 'part', index, count: parts.length, segment });
    }
    emit({ type: 'transcription-complete', identifySpeakers: Boolean(connection.speakerDiarizationMaxBytes) });
    return;
  }
  if (record.processing.phase === 'speakers') {
    try {
      const limit = connection.speakerDiarizationMaxBytes;
      if (!limit) throw new Error('Сервис определения спикеров недоступен.');
      const audio = await readLocalAudio(record.audioId);
      if (!audio) throw new Error('Сохранённое аудио недоступно в этом браузере.');
      if (audio.blob.size > limit) throw new Error(`Запись превышает лимит ${limit / 1_000_000} МБ для определения спикеров.`);
      const turns = await diarizeAudio(connection, audio.blob, signal);
      transcript = labelSpeakers(transcript, turns);
      if (!transcript.some(segment => segment.speaker !== UNKNOWN_SPEAKER)) {
        throw new Error('Не удалось сопоставить голоса с текущей транскрипцией.');
      }
      emit({ type: 'speakers-complete', transcript });
    } catch (error) {
      if (signal.aborted || record.operation === 'speakers') throw error;
      // Speaker information is optional for generating a summary after a new recording.
      emit({ type: 'speakers-complete' });
    }
    return;
  }
  if (transcript.length) {
    const summary = await buildSummary(connection, record, transcript, signal);
    emit({ type: 'summary-complete', summary });
  }
}

export function useAudioMaterials(state: AppState, dispatch: Dispatch<Action>, connection: AssistantConnection | undefined,
  audioCheckpoints: Map<string, AudioCheckpointJob>) {
  const active = useRef<{ id: string; abort: AbortController }>();
  const [wakeCount, wake] = useState(0);
  useEffect(() => () => {
    active.current?.abort.abort();
    active.current = undefined;
    for (const checkpoint of audioCheckpoints.values()) checkpoint.controller.abort();
    audioCheckpoints.clear();
  }, [audioCheckpoints]);

  const waiting = waitingReason(state.settings);
  useEffect(() => {
    const pending = state.authenticated && !waiting ? state.records.filter(record =>
      record.audioId && record.server === state.server?.address && record.status === 'processing' && record.processing) : [];
    const current = active.current;
    if (current && pending.some(record => record.id === current.id)) return;
    current?.abort.abort();
    active.current = undefined;
    const record = pending.at(-1);
    if (!record) return;

    const job = { id: record.id, abort: new AbortController() };
    const { signal } = job.abort;
    active.current = job;
    const emit = (event: AudioMaterialEvent) => {
      if (!signal.aborted) dispatch({ type: 'audio-material', id: record.id, now: Date.now(), event });
    };
    let running = false;
    const run = async () => {
      running = true;
      signal.throwIfAborted();
      const audioId = record.audioId!;
      const checkpoint = audioCheckpoints.get(audioId);
      if (checkpoint?.handedOff) {
        const part = await checkpoint.result;
        signal.throwIfAborted();
        audioCheckpoints.delete(audioId);
        if (part) {
          emit({ type: 'checkpoint', start: part.start, end: part.end, segment: part.segment });
          return;
        }
      }
      const api = connection ?? await reconnectAudio(signal);
      await processAudio(record, api, signal, emit);
    };
    const task = navigator.locks
      ? navigator.locks.request(`thesis-audio-materials:${record.audioId}`, { ifAvailable: true }, lock => lock ? run() : undefined)
      : run();
    void task.catch(error => emit({
      type: 'error',
      message: error instanceof Error && !(error instanceof TypeError) ? error.message : 'Не удалось подключиться к сервису обработки.',
    })).finally(() => {
      if (active.current !== job) return;
      active.current = undefined;
      if (running) wake(value => value + 1);
    });
  }, [state.records, state.server?.address, state.authenticated, waiting, dispatch, connection, wakeCount, audioCheckpoints]);
}
