import { toast as viniToast } from '@vini-ds/ui';
import { createContext, useContext, useEffect, useReducer, useRef, useState, type Dispatch, type ReactNode } from 'react';
import { initialState } from './fixtures.ts';
import { withDemoScale } from './demoScale.ts';
import { canManage, hydrateState, readWorkspacePins, interruptApiReplies, reducer, STORAGE_KEY, type Action } from './model.ts';
import { useAssistantApi, useAssistantApiReplies, type MeetingBrief } from './assistantApi.ts';
import { useAudioMaterials } from './useAudioMaterials.ts';
import { deleteLocalAudio } from './local-audio.ts';
import type { AppState, AudioCheckpointJob, Draft, Recording } from './types.ts';

type RemoveAction = Extract<Action, { type: 'delete-draft' | 'delete-record' }>;
type Store = { state: AppState; dispatch: Dispatch<Action>; removeAudioEntry: (action: RemoveAction) => Promise<void>; notify: (text: string) => void; storageError: boolean; assistantApi: ReturnType<typeof useAssistantApi>; audioCheckpoints: Map<string, AudioCheckpointJob>; preparationCache: { current: { key: string; brief: MeetingBrief } | null }; expandedPreparation: { current: string | null } };
const Context = createContext<Store | null>(null);
export function useStore() { const value = useContext(Context); if (!value) throw new Error('Store is missing'); return value; }

const previewPinsKey = `${STORAGE_KEY}:preview-workspace-pins`;
const previewCapturePrefix = `${STORAGE_KEY}:preview-audio:`;
const previewMode = () => new URLSearchParams(location.search).get('preview') === '1';

function captureEntries(state: AppState) {
  const entries = new Map<string, Draft | Recording>();
  for (const draft of state.drafts) if (draft.capture) entries.set(draft.id, draft);
  for (const record of state.records) if (record.audioId) entries.set(record.audioId, record);
  return entries;
}

function loadPreviewCaptures(fallback: AppState): AppState {
  const records = [];
  const drafts = [];
  for (let index = 0; index < localStorage.length; index++) {
    const key = localStorage.key(index);
    if (!key?.startsWith(previewCapturePrefix)) continue;
    try {
      const item: Draft | Recording = JSON.parse(localStorage.getItem(key) ?? 'null');
      if (!item || typeof item.id !== 'string' || typeof item.title !== 'string' || typeof item.server !== 'string' || typeof item.createdAt !== 'string') continue;
      if ('audioId' in item && item.audioId === key.slice(previewCapturePrefix.length)) records.push(item);
      if ('capture' in item && item.capture === true && key === previewCapturePrefix + item.id) drafts.push({ ...item, paused: true });
    } catch { /* An unreadable capture does not hide other recordings. */ }
  }
  records.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  drafts.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  let workspacePins: AppState['workspacePins'] = [];
  try {
    workspacePins = readWorkspacePins(JSON.parse(sessionStorage.getItem(previewPinsKey) ?? '[]'));
  } catch { /* Invalid preview preferences do not affect recordings. */ }
  return { ...fallback, workspacePins, records: [...records, ...fallback.records], drafts: [...drafts, ...fallback.drafts] };
}

function load() {
  const fallback = withDemoScale(initialState());
  try {
    if (previewMode()) return { state: loadPreviewCaptures(fallback), unreadable: false };
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return { state: fallback, unreadable: false };
    const state = hydrateState(JSON.parse(raw), fallback);
    return { state: withDemoScale({ ...state, dialogs: interruptApiReplies(state.dialogs) }), unreadable: state === fallback };
  } catch { return { state: fallback, unreadable: true }; }
}
export function StoreProvider({ children }: { children: ReactNode }) {
  const [loaded] = useState(load);
  const [state, dispatch] = useReducer(reducer, loaded.state);
  const assistantApi = useAssistantApi();
  const preparationCache = useRef<{ key: string; brief: MeetingBrief } | null>(null);
  const expandedPreparation = useRef<string | null>(null);
  const [audioCheckpoints] = useState(() => new Map<string, AudioCheckpointJob>());
  useAssistantApiReplies(state, dispatch, assistantApi.connection);
  useAudioMaterials(state, dispatch, assistantApi.connection, audioCheckpoints);
  const [storageError, setStorageError] = useState(loaded.unreadable);
  const previousPins = useRef(loaded.state.workspacePins);
  const previousCaptures = useRef(captureEntries(loaded.state));
  useEffect(() => {
    if (loaded.unreadable) return;
    const captures = captureEntries(state);
    try {
      if (previewMode()) {
        if (previousPins.current !== state.workspacePins) {
          sessionStorage.setItem(previewPinsKey, JSON.stringify(state.workspacePins ?? []));
          previousPins.current = state.workspacePins;
        }
        for (const [id, item] of captures) {
          if (previousCaptures.current.get(id) !== item) localStorage.setItem(previewCapturePrefix + id, JSON.stringify(item));
        }
        for (const id of previousCaptures.current.keys()) {
          if (!captures.has(id)) localStorage.removeItem(previewCapturePrefix + id);
        }
      } else {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      }
      previousCaptures.current = captures;
      setStorageError(false);
    } catch { setStorageError(true); }
  }, [state]);
  useEffect(() => { const timer = setInterval(() => dispatch({ type: 'tick', now: Date.now() }), 1000); return () => clearInterval(timer); }, []);
  const answering = state.authenticated && state.dialogs.some(d => d.server === state.server?.address && d.turns.some(t => t.status === 'pending' && !t.apiAttempt));
  useEffect(() => {
    if (!answering) return;
    const timer = setInterval(() => dispatch({ type: 'assistant-tick', now: Date.now() }), 120);
    return () => clearInterval(timer);
  }, [answering]);
  const notify = (text: string) => { viniToast.add({title: text, type:'info', timeout: 4000}); };
  const removeAudioEntry = async (action: RemoveAction) => {
    if (action.type === 'delete-record') {
      const record = state.records.find(item => item.id === action.id);
      if (!record || !canManage(state, record)) return;
      if (record.audioId) {
        await deleteLocalAudio(record.audioId);
        audioCheckpoints.get(record.audioId)?.controller.abort();
        audioCheckpoints.delete(record.audioId);
      }
    } else {
      const draft = state.drafts.find(item => item.id === action.id);
      if (draft?.capture) await deleteLocalAudio(action.id).catch(error => {
        if (draft.seconds > 0 || !draft.paused) throw error;
      });
    }
    dispatch(action);
  };
  return <Context.Provider value={{ state, dispatch, removeAudioEntry, notify, storageError, assistantApi, audioCheckpoints, preparationCache, expandedPreparation }}>{children}</Context.Provider>;
}
