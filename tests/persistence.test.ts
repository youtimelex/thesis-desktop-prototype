import test from 'node:test';
import assert from 'node:assert/strict';
import { OWNER, SERVER } from '../src/fixtures.ts';
import { draftDestinationAvailable, reducer, STORAGE_KEY, workspaceList } from '../src/model.ts';
import { createWriter, openPersistence, storageConflict, storageUnavailable } from '../src/persistence.ts';
import type { AppState, Draft } from '../src/types.ts';

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; },
    getItem: key => values.get(key) ?? null,
    key: index => [...values.keys()][index] ?? null,
    setItem: (key, value) => { values.set(key, value); },
    removeItem: key => { values.delete(key); },
    clear: () => values.clear(),
  };
}

const draft: Draft = {
  id: 'my-audio', server: SERVER, areaId: 'personal', folderId: null, capture: true,
  title: 'Встреча', createdAt: '2026-10-10T09:00:00Z', paused: false, seconds: 12,
};
const capture = (state: AppState) => reducer(state, { type: 'create-draft', draft });
const finish = (state: AppState) => reducer(state, { type: 'finish-draft', id: draft.id, audioSeconds: 12, now: 10000, recordId: 'rec' });
const rename = (state: AppState, id: string, title: string) => ({
  ...state, records: state.records.map(record => record.id === id ? { ...record, title } : record),
});
const disk = (storage: Storage): AppState => JSON.parse(storage.getItem(STORAGE_KEY)!);

test('two tabs retain independent edits, additions and deletions across repeated writes', () => {
  const storage = memoryStorage();
  const first = openPersistence(storage);
  first.save(first.state);
  const second = openPersistence(storage);
  const [a, b, c] = first.state.records;
  const left = capture(rename(first.state, a.id, 'А'));
  const right = rename(second.state, b.id, 'Б');
  assert.ok(first.save(left));
  assert.ok(second.save(right));
  assert.ok(first.save({ ...left, records: left.records.filter(r => r.id !== c.id) }));
  const again = rename(right, b.id, 'В');
  assert.ok(second.save(again));
  assert.equal(disk(storage).records.find(r => r.id === a.id)?.title, 'А');
  assert.equal(disk(storage).records.find(r => r.id === b.id)?.title, 'В');
  assert.equal(disk(storage).records.some(r => r.id === c.id), false);
  assert.equal(disk(storage).drafts[0].id, draft.id);
  assert.equal(disk(storage).drafts[0].paused, false);
  const saved = storage.getItem(STORAGE_KEY);
  assert.equal(second.save(rename(again, a.id, 'Конфликт')), false);
  assert.equal(storage.getItem(STORAGE_KEY), saved);
  assert.equal(second.save(rename(again, c.id, 'Не восстанавливать')), false);
  assert.equal(storage.getItem(STORAGE_KEY), saved);
});

test('a stale draft cannot replace a completed recording or delete its audio', () => {
  const storage = memoryStorage();
  const first = openPersistence(storage);
  const live = capture(first.state);
  assert.ok(first.save(live));
  const second = openPersistence(storage);
  assert.equal(second.state.drafts[0].paused, true);
  const changed = rename(second.state, second.state.records[0].id, 'Другая запись');
  assert.ok(second.save(changed));
  assert.equal(disk(storage).drafts[0].paused, false);
  assert.ok(first.save(finish(live)));
  const saved = storage.getItem(STORAGE_KEY);
  assert.equal(second.checkAudio(draft.id), false);
  const errors: (false | string)[] = [];
  const competing = reducer(changed, { type: 'finish-draft', id: draft.id, audioSeconds: 12, now: 11000, recordId: 'other' });
  createWriter(second, error => errors.push(error)).save(competing);
  assert.deepEqual(errors, [storageConflict]);
  assert.equal(storage.getItem(STORAGE_KEY), saved);
  assert.equal(disk(storage).records.filter(r => r.audioId === draft.id).length, 1);
});

test('deleting a folder and concurrently adding a draft cannot orphan the draft', () => {
  const storage = memoryStorage();
  const first = openPersistence(storage);
  first.save(first.state);
  const second = openPersistence(storage);
  const folder = first.state.folders.find(f => f.areaId === 'personal')!;
  const live = reducer(first.state, { type: 'create-draft', draft: { ...draft, folderId: folder.id } });
  assert.ok(first.save(live));
  assert.equal(second.save(reducer(second.state, { type: 'delete-folder', id: folder.id })), false);
  const restored = openPersistence(storage).state;
  assert.ok(draftDestinationAvailable(restored, restored.drafts[0]));
});

test('unreadable or removed data is never replaced with an old catalogue', () => {
  const storage = memoryStorage();
  const first = openPersistence(storage);
  first.save(first.state);
  storage.setItem(STORAGE_KEY, '{bad');
  const errors: (false | string)[] = [];
  createWriter(first, error => errors.push(error)).save(capture(first.state));
  assert.deepEqual(errors, [storageUnavailable]);
  assert.throws(() => openPersistence(storage));
  assert.equal(storage.getItem(STORAGE_KEY), '{bad');
  storage.removeItem(STORAGE_KEY);
  assert.equal(first.save(capture(first.state)), false);
  assert.equal(storage.getItem(STORAGE_KEY), null);
});

test('pagehide flushes the latest pending state, a delayed lock cannot undo a later write', async () => {
  const storage = memoryStorage();
  const first = openPersistence(storage);
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  const queued = { request: (_name: string, callback: () => void) => waiting.then(callback) };
  const writer = createWriter(first, error => assert.equal(error, false), queued as Pick<LockManager, 'request'>);
  writer.save(first.state);
  writer.save(capture(first.state));
  writer.flush();
  assert.equal(disk(storage).drafts[0].id, draft.id);
  const second = openPersistence(storage);
  assert.ok(second.save(finish(second.state)));
  const saved = storage.getItem(STORAGE_KEY);
  release();
  await waiting;
  assert.equal(storage.getItem(STORAGE_KEY), saved);
});

test('preview restores only a captured destination, without members, invitations or unrelated folders', () => {
  const storage = memoryStorage(), session = memoryStorage();
  const open = () => openPersistence(storage, true, () => session);
  const tab = open();
  const areaId = 'new-area', folderId = 'new-folder';
  let state = reducer(tab.state, { type: 'create-workspace', id: areaId, name: 'Пилот', server: SERVER,
    invitationDrafts: [{ name: 'Пример', email: 'guest@example.test', status: 'not-sent' }] });
  state = reducer(state, { type: 'create-workspace', id: 'other-area', name: 'Иное', server: SERVER });
  state = reducer(state, { type: 'save-folder', folder: { id: folderId, name: 'Отчёты', areaId, server: SERVER } });
  state = reducer(state, { type: 'save-folder', folder: { id: 'other-folder', name: 'Иное', areaId, server: SERVER } });
  assert.ok(tab.save(state));
  assert.equal(storage.length, 0);
  state = reducer(state, { type: 'create-draft', draft: { ...draft, areaId, folderId } });
  assert.ok(tab.save(state));
  const key = STORAGE_KEY + ':preview-audio:' + draft.id;
  assert.doesNotMatch(storage.getItem(key)!, /guest@example.test|other-area|other-folder/);
  const reload = open();
  const restored = reload.state.drafts[0];
  assert.ok(restored.paused && draftDestinationAvailable(reload.state, restored));
  const space = workspaceList(reload.state).find(w => w.id === areaId)!;
  assert.equal(space.name, 'Пилот');
  assert.deepEqual(space.members, []);
  assert.equal(workspaceList(reload.state).some(w => w.id === 'other-area'), false);
  assert.equal(reload.state.folders.some(f => f.id === 'other-folder'), false);
  assert.ok(reload.save(finish(reload.state)));
  assert.equal(tab.checkAudio(draft.id), false);
  assert.equal(tab.save({ ...state, drafts: state.drafts.slice(1) }), false);
  const ready = open();
  assert.equal(ready.state.records[0].audioId, draft.id);
  assert.equal(ready.state.records[0].folderId, folderId);
  assert.equal(ready.state.folders.find(f => f.id === folderId)?.name, 'Отчёты');
  assert.equal(ready.state.drafts.some(d => d.id === draft.id), false);
  assert.ok(ready.save({ ...ready.state, records: ready.state.records.slice(1) }));
  assert.equal(storage.length, 0);
  assert.equal(workspaceList(open().state).some(w => w.id === areaId), false);
});

test('preview keeps legacy entries and rejects foreign destination metadata', () => {
  const storage = memoryStorage(), session = memoryStorage();
  const key = STORAGE_KEY + ':preview-audio:' + draft.id;
  const raw = JSON.stringify(draft);
  storage.setItem(key, raw);
  const tab = openPersistence(storage, true, () => session);
  assert.equal(tab.state.drafts[0].id, draft.id);
  assert.ok(tab.save(tab.state));
  assert.equal(storage.getItem(key), raw);
  for (const [server, owner] of [[SERVER, 'someone-else'], ['another-server', OWNER]]) {
    storage.setItem(key, JSON.stringify({ ...draft, areaId: 'foreign', folderId: 'foreign-folder', previewLocation: {
      workspace: { id: 'foreign', server, owner, name: 'Чужое', color: '#000000' },
      folder: { id: 'foreign-folder', server: SERVER, areaId: 'foreign', name: 'Пример' },
    } }));
    const restored = openPersistence(storage, true, () => session);
    assert.equal(workspaceList(restored.state).some(w => w.id === 'foreign'), false);
    assert.equal(restored.state.folders.some(f => f.id === 'foreign-folder'), false);
  }
});

test('two queued writers commit independent workspaces, pins and settings in lock order', async () => {
  const storage = memoryStorage();
  const left = openPersistence(storage), right = openPersistence(storage);
  let chain = Promise.resolve();
  const locks = { request: (name: string, callback: () => void) => {
    assert.equal(name, STORAGE_KEY);
    chain = chain.then(callback);
    return chain;
  } } as Pick<LockManager, 'request'>;
  const errors: (false | string)[] = [];
  const first = createWriter(left, e => errors.push(e), locks);
  const second = createWriter(right, e => errors.push(e), locks);
  const edit = (state: AppState, id: string) => {
    const created = reducer(state, { type: 'create-workspace', id, name: id, server: SERVER });
    return reducer(created, { type: 'set-workspace-pinned', id, server: SERVER, pinned: true });
  };
  const a = edit(left.state, 'A'), b = edit(right.state, 'B');
  first.save({ ...a, settings: { ...a.settings, agentName: 'Новый агент' } });
  second.save({ ...b, settings: { ...b.settings } });
  await chain;
  assert.deepEqual(errors, [false, false]);
  assert.deepEqual(disk(storage).workspacePins?.map(pin => pin.workspaceId), ['A', 'B']);
  assert.deepEqual(disk(storage).createdWorkspaces?.slice(-2).map(workspace => workspace.id), ['A', 'B']);
  assert.equal(disk(storage).settings.agentName, 'Новый агент');
});

test('preview saves a new folder for an existing space and keeps pins in the session', () => {
  const storage = memoryStorage(), session = memoryStorage();
  const open = () => openPersistence(storage, true, () => session);
  const tab = open();
  const areaId = 'project', folderId = 'team-folder';
  let state = reducer(tab.state, { type: 'save-folder', folder: { id: folderId, name: 'Эскизы', areaId, server: SERVER } });
  state = reducer(state, { type: 'set-workspace-pinned', id: areaId, server: SERVER, pinned: true });
  state = reducer(state, { type: 'create-draft', draft: { ...draft, areaId, folderId } });
  assert.ok(tab.save(state));
  const reload = open();
  assert.ok(draftDestinationAvailable(reload.state, reload.state.drafts[0]));
  assert.equal(reload.state.workspacePins?.[0].workspaceId, areaId);
  assert.equal(openPersistence(storage, true, memoryStorage).state.workspacePins?.length, 0);
  assert.equal(storage.getItem(STORAGE_KEY), null);
  const moved = reducer(reload.state, { type: 'update-draft', id: draft.id, patch: { areaId: 'personal' } });
  assert.ok(reload.save(moved));
  assert.equal(open().state.folders.some(folder => folder.id === folderId), false);
});
