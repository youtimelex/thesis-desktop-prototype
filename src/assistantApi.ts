import { useEffect, useRef, useState, type Dispatch } from 'react';
import { snapshotsAccessible, type Action } from './model.ts';
import { OWNER } from './fixtures.ts';
import { assistantRequest } from './assistantContext.ts';
import config from './assistantApiConfig.json' with { type: 'json' };
import type { AppState, AssistantDialog, Turn } from './types.ts';

const api = '/api/thesis-assistant';
const publishedApi = `https://thesis-desktop-demo.vercel.app${api}`;
export const liveModel = 'GPT-6.2 Sol';
type ReplyEvent = Extract<Action, { type: 'api-reply' }>['event'];
export type AssistantConnection = { base: string; code?: string };

function apiBase() {
  if (new URLSearchParams(location.search).get('preview') !== '1') return;
  if (location.origin === 'http://127.0.0.1:4192') return api;
  if (location.origin === config.publishedOrigin) return publishedApi;
}

async function apiStatus({ base, code }: AssistantConnection, signal: AbortSignal) {
  const response = await fetch(`${base}/status`, {
    credentials: 'omit', headers: code ? { Authorization: `Bearer ${code}` } : undefined, signal,
  });
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('Сервис Ассистента недоступен. Попробуйте ещё раз.');
  }
  return response.json();
}

export function useAssistantApi() {
  const [connection, setConnection] = useState<AssistantConnection>();
  const [accessRequired, setAccessRequired] = useState(false);
  useEffect(() => {
    const base = apiBase();
    if (!base) return;
    const controller = new AbortController();
    void apiStatus({ base }, controller.signal).then(status => {
      if (controller.signal.aborted) return;
      setAccessRequired(base === publishedApi && status.accessRequired === true);
      if (base === api && status.live === true) setConnection({ base });
    }).catch(() => { /* Static builds and ordinary previews use demo data. */ });
    return () => controller.abort();
  }, []);

  async function grantAccess(code: string, signal: AbortSignal) {
    if (apiBase() !== publishedApi) return;
    if (!/^[!-~]{24,256}$/.test(code)) throw new Error('Проверьте код доступа.');
    const candidate = { base: publishedApi, code };
    const status = await apiStatus(candidate, signal);
    signal.throwIfAborted();
    if (status.accessRequired !== true) throw new Error('Сервис Ассистента недоступен. Попробуйте ещё раз.');
    if (status.live !== true) throw new Error('Код доступа не подошёл.');
    setConnection(candidate);
  }

  return { connection, canConnect: accessRequired && !connection, grantAccess };
}

async function post({ base, code }: AssistantConnection, action: string, body: string | Blob, contentType: string, signal: AbortSignal) {
  const response = await fetch(`${base}/${action}`, {
    method: 'POST', credentials: 'omit', body, signal,
    headers: { 'Content-Type': contentType, ...(code ? { Authorization: `Bearer ${code}` } : {}) },
  });
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    throw new Error(typeof result?.error === 'string' ? result.error : 'Сервис Ассистента недоступен.');
  }
  return response;
}

export async function transcribeDictation(connection: AssistantConnection, audio: Blob, signal: AbortSignal): Promise<string> {
  const response = await post(connection, 'transcribe', audio, audio.type, signal);
  const { transcript } = await response.json();
  if (typeof transcript !== 'string' || !transcript.trim()) throw new Error('Речь не распознана. Попробуйте ещё раз.');
  return transcript;
}

async function streamReply(connection: AssistantConnection, dialog: AssistantDialog, turn: Turn, signal: AbortSignal, emit: (event: ReplyEvent) => void) {
  const response = await post(connection, 'answer', JSON.stringify(assistantRequest(dialog, turn)), 'application/json', signal);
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
