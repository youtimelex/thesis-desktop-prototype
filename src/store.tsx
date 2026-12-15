import { toast as viniToast } from '@vini-ds/ui';
import { createContext, useContext, useEffect, useLayoutEffect, useReducer, useRef, useState, type Dispatch, type ReactNode } from 'react';
import { canManage, reducer, type Action } from './model.ts';
import { browserPersistence, createWriter, storageConflict, storageUnavailable } from './persistence.ts';
import { useAssistantApi, useAssistantApiReplies, type MeetingBrief } from './assistantApi.ts';
import { useAudioMaterials } from './useAudioMaterials.ts';
import { deleteLocalAudio } from './local-audio.ts';
import type { AppState, AudioCheckpointJob } from './types.ts';

type RemoveAction = Extract<Action, { type: 'delete-draft' | 'delete-record' }>;
type Store = { state: AppState; dispatch: Dispatch<Action>; removeAudioEntry: (action: RemoveAction) => Promise<void>; notify: (text: string) => void; storageError: false | string; assistantApi: ReturnType<typeof useAssistantApi>; audioCheckpoints: Map<string, AudioCheckpointJob>; preparationCache: { current: { key: string; brief: MeetingBrief } | null }; expandedPreparation: { current: string | null } };
const Context = createContext<Store | null>(null);
export function useStore() { const value = useContext(Context); if (!value) throw new Error('Store is missing'); return value; }

export function StoreProvider({ children }: { children: ReactNode }) {
  const [loaded] = useState(browserPersistence);
  const [state, dispatch] = useReducer(reducer, loaded.state);
  const assistantApi = useAssistantApi();
  const preparationCache = useRef<{ key: string; brief: MeetingBrief } | null>(null);
  const expandedPreparation = useRef<string | null>(null);
  const [audioCheckpoints] = useState(() => new Map<string, AudioCheckpointJob>());
  useAssistantApiReplies(state, dispatch, assistantApi.connection);
  useAudioMaterials(state, dispatch, assistantApi.connection, audioCheckpoints);
  const [storageError, setStorageError] = useState<false | string>(loaded.repository ? false : storageUnavailable);
  const [writer] = useState(() => createWriter(loaded.repository, setStorageError, loaded.locks));
  useLayoutEffect(() => writer.save(state), [state, writer]);
  useEffect(() => {
    window.addEventListener('pagehide', writer.flush);
    return () => window.removeEventListener('pagehide', writer.flush);
  }, [writer]);
  useEffect(() => { const timer = setInterval(() => dispatch({ type: 'tick', now: Date.now() }), 1000); return () => clearInterval(timer); }, []);
  const answering = state.authenticated && state.dialogs.some(d => d.server === state.server?.address && d.turns.some(t => t.status === 'pending' && !t.apiAttempt));
  useEffect(() => {
    if (!answering) return;
    const timer = setInterval(() => dispatch({ type: 'assistant-tick', now: Date.now() }), 120);
    return () => clearInterval(timer);
  }, [answering]);
  const notify = (text: string) => { viniToast.add({title: text, type:'info', timeout: 4000}); };
  function checkAudio(id: string) {
    // Never delete the IndexedDB blob while the catalogue cannot be saved.
    const error = writer.flush();
    if (error) throw new Error(error);
    if (!loaded.repository?.checkAudio(id)) {
      setStorageError(storageConflict);
      throw new Error(storageConflict);
    }
  }
  const removeAudioEntry = async (action: RemoveAction) => {
    if (action.type === 'delete-record') {
      const record = state.records.find(item => item.id === action.id);
      if (!record || !canManage(state, record)) return;
      if (record.audioId) {
        checkAudio(record.audioId);
        await deleteLocalAudio(record.audioId);
        audioCheckpoints.get(record.audioId)?.controller.abort();
        audioCheckpoints.delete(record.audioId);
      }
    } else {
      const draft = state.drafts.find(item => item.id === action.id);
      if (draft?.capture) {
        checkAudio(action.id);
        await deleteLocalAudio(action.id).catch(error => {
          if (draft.seconds > 0 || !draft.paused) throw error;
        });
      }
    }
    dispatch(action);
  };
  return <Context.Provider value={{ state, dispatch, removeAudioEntry, notify, storageError, assistantApi, audioCheckpoints, preparationCache, expandedPreparation }}>{children}</Context.Provider>;
}
