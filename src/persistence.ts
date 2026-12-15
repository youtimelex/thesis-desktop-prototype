import { withDemoScale } from './demoScale.ts';
import { initialState } from './fixtures.ts';
import { hydrateState, interruptApiReplies, STORAGE_KEY } from './model.ts';
import { previewCaptures } from './previewCaptures.ts';
import type { AppState, WorkspacePin } from './types.ts';

export const storageUnavailable = 'Не удалось сохранить изменения. Не закрывайте страницу. Проверьте доступ к хранилищу браузера.';
export const storageConflict = 'Данные изменились в другой вкладке. Последние изменения остались только здесь. Скопируйте их перед обновлением страницы.';

type Repository = {
  state: AppState;
  save(next: AppState): boolean;
  checkAudio(id: string): boolean;
};
type Item = { id: string } | WorkspacePin;
const key = (item: Item) => 'id' in item ? item.id : JSON.stringify([item.workspaceId, item.server, item.owner]);
const same = (left: unknown, right: unknown) => left === right || JSON.stringify(left) === JSON.stringify(right);

class Conflict extends Error {}

// Only apply the edits made in this tab. The disk version of any edited item
// must match the one this tab read (or already contain the exact same edit).
function mergeItems<T extends Item>(before: T[] = [], after: T[] = [], base: T[] = [], disk: T[] = [], append = false) {
  const index = (items: T[]) => {
    const byId = new Map(items.map(item => [key(item), item]));
    if (byId.size !== items.length) throw new Error('Ambiguous catalogue entries');
    return byId;
  };
  const existing = index(before), desired = index(after), expected = index(base), stored = index(disk);
  const added: T[] = [];
  for (const id of new Set([...existing.keys(), ...desired.keys()])) {
    const next = desired.get(id);
    if (same(existing.get(id), next)) continue;
    // A missing draft could already have been finalized as a different record.
    if (!same(expected.get(id), stored.get(id)) && (!next || !same(next, stored.get(id)))) throw new Conflict();
    if (next === undefined) stored.delete(id);
    else if (stored.has(id)) stored.set(id, next);
    else added.push(next);
  }
  return append ? [...stored.values(), ...added] : [...added, ...stored.values()];
}

function applyEdits(before: AppState, after: AppState, base: AppState, disk: AppState): AppState {
  if (!same(base.server, disk.server) || base.authenticated !== disk.authenticated) throw new Conflict();
  const result = { ...disk, server: after.server, authenticated: after.authenticated };
  if (!same(before.settings, after.settings)) {
    if (!same(base.settings, disk.settings) && !same(after.settings, disk.settings)) throw new Conflict();
    result.settings = after.settings;
  }
  for (const field of ['records', 'drafts', 'dialogs', 'meetings', 'folders', 'createdWorkspaces',
    'workspacePins', 'workspaceDetails', 'memberSelections'] as const) {
    if (before[field] === after[field]) continue;
    const append = field !== 'records' && field !== 'drafts' && field !== 'dialogs' && field !== 'meetings';
    const merged = mergeItems<Item>(before[field], after[field], base[field], disk[field], append);
    Object.assign(result, { [field]: merged });
  }
  // A folder deletion racing a move/new capture must not orphan that recording.
  if (base !== disk) {
    const removed = new Set([...base.folders, ...disk.folders].map(f => f.id));
    for (const folder of result.folders) removed.delete(folder.id);
    if (removed.size && [...result.records, ...result.drafts].some(item => item.folderId && removed.has(item.folderId))) throw new Conflict();
  }
  return result;
}

function catalogue(storage: Storage, fallback: AppState): Repository {
  const read = (raw: string) => {
    const parsed: AppState = JSON.parse(raw);
    const hydrated = hydrateState(parsed, fallback);
    if (hydrated === fallback) throw new Error('Invalid catalogue');
    return { stored: withDemoScale(parsed), state: withDemoScale({ ...hydrated, dialogs: interruptApiReplies(hydrated.dialogs) }) };
  };
  let snapshot = storage.getItem(STORAGE_KEY);
  const initial = snapshot === null ? { stored: fallback, state: fallback } : read(snapshot);
  let previous = initial.state;
  // Hydration pauses drafts and interrupts pending replies for this UI only.
  // Keep the original data for comparison so other tabs can keep recording.
  let base = initial.stored;
  let latest = base;
  function current() {
    const raw = storage.getItem(STORAGE_KEY);
    if (raw === snapshot) return latest;
    if (raw === null) throw new Conflict();
    return read(raw).stored;
  }
  const audio = (data: AppState, id: string) => data.records.find(r => r.audioId === id) ?? data.drafts.find(d => d.capture && d.id === id);
  return {
    state: previous,
    checkAudio(id) {
      try { return same(audio(base, id), audio(current(), id)); }
      catch { return false; }
    },
    save(next) {
      if (previous === next && snapshot !== null) return true;
      try {
        const disk = current();
        const merged = applyEdits(previous, next, base, disk);
        // Keep the local baseline separate from peer edits, even after a
        // successful merge. A later local edit must still detect conflicts.
        const local = disk === base ? merged : applyEdits(previous, next, base, base);
        const raw = JSON.stringify(merged);
        storage.setItem(STORAGE_KEY, raw);
        snapshot = raw;
        latest = merged;
        base = local;
        previous = next;
        return true;
      } catch (error) {
        if (error instanceof Conflict) return false;
        throw error;
      }
    },
  };
}

export function openPersistence(storage: Storage, preview = false, session = () => sessionStorage): Repository {
  const fallback = withDemoScale(initialState());
  return preview ? previewCaptures(fallback, storage, session) : catalogue(storage, fallback);
}

export function browserPersistence() {
  try {
    const preview = new URLSearchParams(location.search).get('preview') === '1';
    const repository = openPersistence(localStorage, preview);
    return { state: repository.state, repository, locks: preview ? undefined : navigator.locks };
  } catch {
    return { state: withDemoScale(initialState()), repository: null, locks: undefined };
  }
}

// Coalesce renders while waiting for another tab. pagehide drains the same
// pending slot synchronously, so a late lock callback cannot replay stale data.
export function createWriter(repository: Repository | null, report: (error: false | string) => void, locks?: Pick<LockManager, 'request'>) {
  let pending: AppState | undefined;
  let queued = false;
  let error: false | string = repository ? false : storageUnavailable;
  function flush() {
    if (!repository || !pending) return error;
    const next = pending;
    pending = undefined;
    try { error = repository.save(next) ? false : storageConflict; }
    catch { error = storageUnavailable; }
    report(error);
    return error;
  }
  function save(next: AppState) {
    if (!repository) return;
    pending = next;
    if (!locks) { flush(); return; }
    if (queued) return;
    queued = true;
    const write = () => { queued = false; flush(); };
    try { void locks.request(STORAGE_KEY, write).catch(write); }
    catch { write(); }
  }
  return { save, flush };
}
