import { OWNER } from './fixtures.ts';
import { areaAvailable, readWorkspacePins, STORAGE_KEY } from './model.ts';
import type { AppState, CreatedWorkspace, Draft, Folder, Recording } from './types.ts';

const pinsKey = `${STORAGE_KEY}:preview-workspace-pins`;
const prefix = `${STORAGE_KEY}:preview-audio:`;
type Capture = Draft | Recording;
type Location = {
  workspace?: Pick<CreatedWorkspace, 'id' | 'server' | 'owner' | 'name' | 'color'>;
  folder?: Folder;
};

function captures(state: AppState) {
  const entries = new Map<string, Capture>();
  for (const draft of state.drafts) if (draft.capture) entries.set(draft.id, draft);
  for (const record of state.records) if (record.audioId) entries.set(record.audioId, record);
  return entries;
}

// A saved recording and its destination share one storage key and lifetime.
// Never persist the demo's invitations, members or unrelated workspaces here.
function destination(item: Capture, state: AppState, fixtures: AppState): Location | undefined {
  const { areaId, folderId, server } = item;
  const result: Location = {};
  if (areaId && !areaAvailable(fixtures, areaId)) {
    const space = state.createdWorkspaces?.find(w => w.id === areaId && w.server === server && w.owner === OWNER);
    if (space) {
      const detail = state.workspaceDetails?.find(w => w.workspaceId === areaId && w.server === server && w.owner === OWNER);
      result.workspace = { id: space.id, server, owner: OWNER, name: detail?.name ?? space.name, color: space.color };
    }
  }
  if (folderId && !fixtures.folders.some(f => f.id === folderId)) {
    const folder = state.folders.find(f => f.id === folderId && f.server === server && f.areaId === areaId);
    if (folder) result.folder = { id: folderId, server, areaId, name: folder.name };
  }
  return result.workspace || result.folder ? result : undefined;
}

function restoreDestination(state: AppState, item: Capture, location?: Location) {
  const { areaId, folderId, server } = item;
  if (!areaId || server !== state.server?.address) return;
  const workspace = location?.workspace;
  if (workspace && workspace.id === areaId && workspace.server === server && workspace.owner === OWNER &&
      typeof workspace.name === 'string' && workspace.name.trim() && typeof workspace.color === 'string' &&
      !['all', 'legacy', 'root'].includes(areaId) && !areaAvailable(state, areaId)) {
    state.createdWorkspaces!.push({
      id: areaId, server, owner: OWNER, name: workspace.name, color: workspace.color, description: '', members: [],
    });
  }
  const folder = location?.folder;
  if (folderId && folder && folder.id === folderId && folder.server === server && folder.areaId === areaId &&
      typeof folder.name === 'string' && folder.name.trim() && areaAvailable(state, areaId) &&
      !state.folders.some(f => f.id === folderId)) {
    state.folders.push({ id: folderId, server, areaId, name: folder.name });
  }
}

export function previewCaptures(fixtures: AppState, storage: Storage, session: () => Storage) {
  const state = { ...fixtures, createdWorkspaces: [...fixtures.createdWorkspaces ?? []], folders: [...fixtures.folders] };
  const records: Recording[] = [];
  const drafts: Draft[] = [];
  const saved = new Map<string, string>();
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    if (!key?.startsWith(prefix)) continue;
    const raw = storage.getItem(key);
    if (!raw) continue;
    try {
      const { previewLocation, ...item }: Capture & { previewLocation?: Location } = JSON.parse(raw);
      if (typeof item.id !== 'string' || typeof item.title !== 'string' || typeof item.server !== 'string' || typeof item.createdAt !== 'string') continue;
      if ('audioId' in item && item.audioId === key.slice(prefix.length)) records.push(item);
      else if ('capture' in item && item.capture === true && key === prefix + item.id) drafts.push({ ...item, paused: true });
      else continue;
      saved.set(key, raw);
      restoreDestination(state, item, previewLocation);
    } catch { /* An unreadable capture does not hide other recordings. */ }
  }
  records.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  drafts.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  state.records = [...records, ...fixtures.records];
  state.drafts = [...drafts, ...fixtures.drafts];
  try {
    state.workspacePins = readWorkspacePins(JSON.parse(session().getItem(pinsKey) ?? '[]'));
  } catch { state.workspacePins = []; }

  let previous: AppState = state;
  let entries = captures(state);
  function checkAudio(id: string) {
    const key = prefix + id;
    return storage.getItem(key) === (saved.get(key) ?? null);
  }
  function save(next: AppState) {
    const current = captures(next);
    const updates = new Map<string, string | null>();
    const changed = previous.folders !== next.folders || previous.createdWorkspaces !== next.createdWorkspaces ||
      previous.workspaceDetails !== next.workspaceDetails;
    for (const [id, item] of current) {
      if (entries.get(id) === item && (!changed ||
          JSON.stringify(destination(item, previous, fixtures)) === JSON.stringify(destination(item, next, fixtures)))) continue;
      if (!checkAudio(id)) return false;
      updates.set(prefix + id, JSON.stringify({ ...item, previewLocation: destination(item, next, fixtures) }));
    }
    for (const id of entries.keys()) {
      if (current.has(id)) continue;
      if (!checkAudio(id)) return false;
      updates.set(prefix + id, null);
    }
    for (const [key, raw] of updates) {
      if (raw === null) {
        storage.removeItem(key);
        saved.delete(key);
      } else {
        storage.setItem(key, raw);
        saved.set(key, raw);
      }
    }
    if (previous.workspacePins !== next.workspacePins) {
      session().setItem(pinsKey, JSON.stringify(next.workspacePins ?? []));
    }
    previous = next;
    entries = current;
    return true;
  }
  return { state, save, checkAudio };
}
