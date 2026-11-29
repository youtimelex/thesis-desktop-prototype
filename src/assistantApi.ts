import { useEffect, useRef, useState, type Dispatch } from 'react';
import { snapshotsAccessible, type Action } from './model.ts';
import { OWNER } from './fixtures.ts';
import { assistantRequest } from './assistantContext.ts';
import type { AppState, AssistantDialog, Turn } from './types.ts';

const api = '/api/thesis-assistant';
export const liveModel = 'GPT-6.2 Sol';
type ReplyEvent = Extract<Action, { type: 'api-reply' }>['event'];

export function useAssistantApiEnabled() {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    if (location.origin !== 'http://127.0.0.1:4192'
      || new URLSearchParams(location.search).get('preview') !== '1') return;
    const controller = new AbortController();
    void fetch(api + '/status', { signal: controller.signal }).then(async response => {
      if (response.ok && response.headers.get('content-type')?.includes('application/json')) {
        const status = await response.json();
        if (!controller.signal.aborted) setEnabled(status.live === true);
      }
    }).catch(() => { /* Static builds and ordinary previews use demo data. */ });
    return () => controller.abort();
  }, []);
  return enabled;
}

async function post(action: string, body: string | Blob, contentType: string, signal: AbortSignal) {
  const response = await fetch(`${api}/${action}`, {
    method: 'POST', headers: { 'Content-Type': contentType }, body, signal,
  });
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    throw new Error(typeof result?.error === 'string' ? result.error : 'Сервис Ассистента недоступен.');
  }
  return response;
}

export async function transcribeDictation(audio: Blob, signal: AbortSignal): Promise<string> {
  const response = await post('transcribe', audio, audio.type, signal);
  const { transcript } = await response.json();
  if (typeof transcript !== 'string' || !transcript.trim()) throw new Error('Речь не распознана. Попробуйте ещё раз.');
  return transcript;
}

async function streamReply(dialog: AssistantDialog, turn: Turn, signal: AbortSignal, emit: (event: ReplyEvent) => void) {
  const response = await post('answer', JSON.stringify(assistantRequest(dialog, turn)), 'application/json', signal);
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

export function useAssistantApiReplies(state: AppState, dispatch: Dispatch<Action>) {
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
      if (entry && state.settings.network !== 'offline' && snapshotsAccessible(state, entry.turn.snapshots)) continue;
      controller.abort();
      requests.current.delete(attempt);
    }
    for (const [attempt, { dialog, turn }] of pending) {
      if (requests.current.has(attempt)) continue;
      const emit = (event: ReplyEvent) => dispatch({ type: 'api-reply', id: dialog.id, turnId: turn.id, attempt, event, now: Date.now() });
      if (state.settings.network === 'offline' || !snapshotsAccessible(state, turn.snapshots)) {
        emit({ type: 'error', error: 'Запрос прерван.' });
        continue;
      }
      const controller = new AbortController();
      requests.current.set(attempt, controller);
      void streamReply(dialog, turn, controller.signal, event => {
        if (!controller.signal.aborted) emit(event);
      }).catch(error => {
        if (!controller.signal.aborted) emit({
          type: 'error',
          error: error instanceof TypeError ? 'Сервис Ассистента недоступен. Можно повторить запрос.'
            : error instanceof Error ? error.message : 'Не удалось получить ответ. Можно повторить запрос.',
        });
      });
    }
  }, [state, dispatch]);
}
