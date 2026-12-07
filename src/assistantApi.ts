import { useEffect, useRef, useState, type Dispatch } from 'react';
import { snapshotsAccessible, type Action } from './model.ts';
import { OWNER } from './fixtures.ts';
import { assistantRequest } from './assistantContext.ts';
import { compactPartSeconds } from './local-audio.ts';
import config from './assistantApiConfig.json' with { type: 'json' };
import type { AppState, AssistantDialog, Recording, TranscriptWord, Turn } from './types.ts';

const api = '/api/thesis-assistant';
const publishedApi = `https://thesis-desktop-demo.vercel.app${api}`;
export const liveModel = 'GPT-6.2 Sol';
type ReplyEvent = Extract<Action, { type: 'api-reply' }>['event'];
export type AssistantConnection = {
  base: string;
  speakerDiarizationMaxBytes?: number;
  recorderRealtime?: boolean;
  recorderPartSeconds?: number;
};
export type SpeakerTurn = { speaker: string; text: string; start: number; end: number };

function apiBase() {
  if (new URLSearchParams(location.search).get('preview') !== '1') return;
  if (location.origin === 'http://127.0.0.1:4192') return api;
  if (location.origin === config.publishedOrigin) return publishedApi;
}

async function apiStatus({ base }: AssistantConnection, signal: AbortSignal) {
  const response = await fetch(`${base}/status`, {
    credentials: 'omit', signal,
  });
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('Сервис Ассистента недоступен. Попробуйте ещё раз.');
  }
  return response.json();
}

export function useAssistantApi() {
  const [connection, setConnection] = useState<AssistantConnection>();
  useEffect(() => {
    const controller = new AbortController();
    void connectAssistantApi(controller.signal).then(result => {
      if (!controller.signal.aborted) setConnection(result);
    }).catch(() => { /* Static builds and ordinary previews use demo data. */ });
    return () => controller.abort();
  }, []);

  return { connection };
}

export async function connectAssistantApi(signal: AbortSignal): Promise<AssistantConnection | undefined> {
  const base = apiBase();
  if (!base) return;
  const connection = { base };
  const status = await apiStatus(connection, AbortSignal.any([signal, AbortSignal.timeout(10_000)]));
  if (status.live === true && status.configured !== false) {
    const maxBytes = status.speakerDiarizationMaxBytes;
    return { ...connection, recorderRealtime: status.recorderRealtime === true,
      recorderPartSeconds: [80, compactPartSeconds].includes(status.recorderPartSeconds) ? status.recorderPartSeconds : undefined,
      speakerDiarizationMaxBytes: Number.isSafeInteger(maxBytes) && maxBytes > 0 ? maxBytes : undefined };
  }
}

class AssistantApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export type MeetingBriefPoint = { text: string; recordId: string };
export type MeetingBrief = { decisions: MeetingBriefPoint[]; questions: MeetingBriefPoint[] };

export async function generateMeetingBrief(body: string, signal: AbortSignal): Promise<MeetingBrief> {
  const base = apiBase();
  if (!base) throw new Error('Для подготовки откройте прототип в режиме предпросмотра с Ассистентом.');
  const response = await post({ base }, 'preparation', body, 'application/json', signal);
  const result = await response.json();
  const valid = (points: unknown) => Array.isArray(points) && points.every(point =>
    typeof point?.text === 'string' && point.text.trim() && typeof point.recordId === 'string');
  if (!valid(result?.decisions) || !valid(result?.questions)) throw new Error('Ассистент вернул неполную подготовку.');
  return result;
}

export async function diarizeAudio(connection: AssistantConnection, audio: Blob, signal: AbortSignal): Promise<SpeakerTurn[]> {
  const response = await post(connection, 'transcribe?diarization=1', audio, audio.type, signal);
  const { turns } = await response.json();
  return turns;
}

async function post({ base }: AssistantConnection, action: string, body: string | Blob, contentType: string, signal: AbortSignal) {
  const response = await fetch(`${base}/${action}`, {
    method: 'POST', credentials: 'omit', body, signal,
    headers: { 'Content-Type': contentType },
  });
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    throw new AssistantApiError(typeof result?.error === 'string' ? result.error : 'Сервис Ассистента недоступен.', response.status);
  }
  return response;
}

function transcriptionWords(text: string, value: unknown): TranscriptWord[] | undefined {
  if (!Array.isArray(value) || !value.length || value.length > text.length) return;
  const words: TranscriptWord[] = [];
  let lastOffset = 0;
  let lastEnd = 0;
  for (const word of value) {
    if (!word) return;
    const { from, to, start, end } = word as TranscriptWord;
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < lastOffset || to <= from || to > text.length
      || !Number.isFinite(start) || !Number.isFinite(end) || start < lastEnd || end <= start) return;
    words.push({ from, to, start, end });
    lastOffset = to;
    lastEnd = end;
  }
  return words;
}

async function requestTranscription(connection: AssistantConnection, audio: Blob, signal: AbortSignal, timed = false, livePreview = false) {
  const path = timed ? 'transcribe?timestamps=word' + (livePreview ? '&preview=1' : '')
    + (audio.size > 2_000_000 ? '&longRecording=1' : '') : 'transcribe';
  const response = await post(connection, path, audio, audio.type, signal);
  const { transcript, words } = await response.json();
  if (typeof transcript !== 'string' || !transcript.trim()) throw new Error('Речь не распознана. Попробуйте ещё раз.');
  return { text: transcript, words: timed ? transcriptionWords(transcript, words) : undefined };
}

export async function transcribeDictation(connection: AssistantConnection, audio: Blob, signal: AbortSignal): Promise<string> {
  return (await requestTranscription(connection, audio, signal)).text;
}

async function streamReply(connection: AssistantConnection, dialog: AssistantDialog, turn: Turn, signal: AbortSignal, emit: (event: ReplyEvent) => void) {
  return readReply(connection, assistantRequest(dialog, turn), signal, emit);
}

export async function transcribeAudioPart(connection: AssistantConnection, audio: Blob, signal: AbortSignal, livePreview = false) {
  try { return await requestTranscription(connection, audio, signal, true, livePreview); }
  catch (error) {
    if (error instanceof AssistantApiError && error.status === 422) return undefined;
    throw error;
  }
}

export async function summarizeAudioText(connection: AssistantConnection, record: Pick<Recording, 'id' | 'title'>,
  text: string, finalSummary: boolean, signal: AbortSignal) {
  const question = finalSummary
    ? 'Подготовь резюме записи на русском в Markdown. Кратко изложи главное и выдели явно принятые решения и следующие шаги. Указывай исполнителей и сроки, только если они есть в тексте. Пропусти разделы, для которых в источнике нет сведений.'
    : 'Выдели факты и договорённости из части записи для последующего общего резюме. Сохрани явно названных исполнителей и сроки. Пиши кратко, не добавляй сведений.';
  let summary = '';
  await readReply(connection, {
    question,
    sources: [{ recordId: record.id, title: record.title, material: 'transcript', text }],
    attachments: [],
    history: [],
  }, signal, event => {
    if (event.type === 'delta') summary += event.text;
    if (event.type === 'error') throw new Error(event.error);
  });
  if (!summary.trim()) throw new Error('Сервис вернул пустое резюме.');
  return summary.trim();
}

async function readReply(connection: AssistantConnection, input: unknown, signal: AbortSignal, emit: (event: ReplyEvent) => void) {
  const response = await post(connection, 'answer', JSON.stringify(input), 'application/json', signal);
  if (!response.headers.get('content-type')?.includes('application/x-ndjson') || !response.body) {
    throw new Error('Сервер не вернул поток ответа.');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let end = buffer.indexOf('\n');
      while (end !== -1) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 1);
        const event: ReplyEvent = JSON.parse(line);
        emit(event);
        if (event.type === 'done' || event.type === 'error') return;
        end = buffer.indexOf('\n');
      }
    }
    throw new Error('Соединение прервалось. Можно повторить запрос.');
  } finally {
    void reader.cancel().catch(() => undefined);
  }
}

export function useAssistantApiReplies(state: AppState, dispatch: Dispatch<Action>, connection?: AssistantConnection) {
  const requests = useRef(new Map<string, AbortController>());
  useEffect(() => {
    const active = requests.current;
    return () => {
      for (const controller of active.values()) controller.abort();
      active.clear();
    };
  }, []);
  useEffect(() => {
    const pending = new Map<string, { dialog: AssistantDialog; turn: Turn }>();
    if (state.authenticated) {
      for (const dialog of state.dialogs) {
        if (dialog.server !== state.server?.address || dialog.owner !== OWNER) continue;
        for (const turn of dialog.turns) {
          if (turn.apiAttempt && turn.status === 'pending') pending.set(turn.apiAttempt, { dialog, turn });
        }
      }
    }
    for (const [attempt, controller] of requests.current) {
      const entry = pending.get(attempt);
      if (entry && connection && state.settings.network !== 'offline' && snapshotsAccessible(state, entry.turn.snapshots)) continue;
      controller.abort();
      requests.current.delete(attempt);
    }
    for (const [attempt, { dialog, turn }] of pending) {
      if (requests.current.has(attempt)) continue;
      const emit = (event: ReplyEvent) => dispatch({ type: 'api-reply', id: dialog.id, turnId: turn.id, attempt, event, now: Date.now() });
      if (!connection || state.settings.network === 'offline' || !snapshotsAccessible(state, turn.snapshots)) {
        emit({ type: 'error', error: 'Запрос прерван.' });
        continue;
      }
      const controller = new AbortController();
      requests.current.set(attempt, controller);
      void streamReply(connection, dialog, turn, controller.signal, event => {
        if (!controller.signal.aborted) emit(event);
      }).catch(error => {
        if (!controller.signal.aborted) emit({
          type: 'error',
          error: error instanceof TypeError ? 'Сервис Ассистента недоступен. Можно повторить запрос.'
            : error instanceof Error ? error.message : 'Не удалось получить ответ. Можно повторить запрос.',
        });
      });
    }
  }, [state, dispatch, connection]);
}
